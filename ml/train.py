"""Fine-tune MobileNetV3-Large on the eight SegreGate waste categories.

    python train.py                 # full run
    python train.py --quick         # short run, for checking the plumbing

Two phases: the ImageNet backbone is frozen while the new head learns, then
everything is unfrozen at a low learning rate. Picks the checkpoint with the
best validation macro-F1, not the best accuracy, so a big class cannot carry a
weak one. Writes runs/<name>/best.pt and runs/<name>/history.json.
"""
import argparse
import json
import time
from collections import Counter
from pathlib import Path

import torch
import torch.nn as nn
from torch.utils.data import DataLoader, WeightedRandomSampler
from torchvision import datasets, transforms
from torchvision.models import MobileNet_V3_Large_Weights, mobilenet_v3_large

from taxonomy import CLASSES

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
RUNS = HERE / "runs"

IMG = 224
MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]


def loaders(batch: int, workers: int):
    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(IMG, scale=(0.55, 1.0), ratio=(0.75, 1.33)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomApply([transforms.RandomRotation(18)], p=0.5),
        transforms.ColorJitter(brightness=0.3, contrast=0.3, saturation=0.3, hue=0.04),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
        # Phones take cluttered, partly-occluded photos; teach the model to cope.
        transforms.RandomErasing(p=0.25, scale=(0.02, 0.15)),
    ])
    eval_tf = transforms.Compose([
        transforms.Resize(int(IMG * 1.14)),
        transforms.CenterCrop(IMG),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])

    train_ds = datasets.ImageFolder(DATA / "train", train_tf)
    val_ds = datasets.ImageFolder(DATA / "val", eval_tf)
    if train_ds.classes != CLASSES:
        raise SystemExit(f"folder classes {train_ds.classes} != taxonomy {CLASSES}")

    # The categories are uneven (plastic has many more photos than e-waste).
    # Sample inversely to class size so every category gets equal attention.
    counts = Counter(train_ds.targets)
    per_class = {c: 1.0 / counts[c] for c in counts}
    weights = [per_class[t] for t in train_ds.targets]
    sampler = WeightedRandomSampler(weights, num_samples=len(train_ds), replacement=True)

    common = dict(num_workers=workers, pin_memory=True, persistent_workers=workers > 0)
    return (
        DataLoader(train_ds, batch_size=batch, sampler=sampler, drop_last=True, **common),
        DataLoader(val_ds, batch_size=batch, shuffle=False, **common),
        counts,
    )


def build_model(device):
    m = mobilenet_v3_large(weights=MobileNet_V3_Large_Weights.IMAGENET1K_V2)
    in_f = m.classifier[-1].in_features
    m.classifier[-1] = nn.Linear(in_f, len(CLASSES))
    return m.to(device)


def macro_f1(conf: torch.Tensor) -> float:
    """Unweighted mean F1 over classes, from a confusion matrix (true x pred)."""
    f1s = []
    for i in range(conf.size(0)):
        tp = conf[i, i].item()
        fp = conf[:, i].sum().item() - tp
        fn = conf[i, :].sum().item() - tp
        f1s.append(0.0 if tp == 0 else 2 * tp / (2 * tp + fp + fn))
    return sum(f1s) / len(f1s)


@torch.no_grad()
def evaluate(model, loader, device):
    model.eval()
    n = len(CLASSES)
    conf = torch.zeros(n, n, dtype=torch.long)
    correct = total = 0
    for x, y in loader:
        x = x.to(device, non_blocking=True)
        with torch.autocast("cuda", enabled=device.type == "cuda"):
            pred = model(x).argmax(1).cpu()
        for t, p in zip(y, pred):
            conf[t, p] += 1
        correct += (pred == y).sum().item()
        total += y.numel()
    return correct / max(total, 1), macro_f1(conf), conf


def run_epochs(model, train_dl, val_dl, device, epochs, lr, params, label, history, best, out):
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=lr, total_steps=epochs * len(train_dl), pct_start=0.25)
    scaler = torch.amp.GradScaler("cuda", enabled=device.type == "cuda")
    crit = nn.CrossEntropyLoss(label_smoothing=0.1)

    for ep in range(1, epochs + 1):
        model.train()
        t0, run_loss, seen = time.time(), 0.0, 0
        for x, y in train_dl:
            x, y = x.to(device, non_blocking=True), y.to(device, non_blocking=True)
            opt.zero_grad(set_to_none=True)
            with torch.autocast("cuda", enabled=device.type == "cuda"):
                loss = crit(model(x), y)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            sched.step()
            run_loss += loss.item() * y.size(0)
            seen += y.size(0)
        acc, f1, _ = evaluate(model, val_dl, device)
        history.append({"phase": label, "epoch": ep, "loss": run_loss / max(seen, 1),
                        "val_acc": acc, "val_macro_f1": f1, "secs": round(time.time() - t0, 1)})
        star = ""
        if f1 > best["f1"]:
            best.update(f1=f1, acc=acc, phase=label, epoch=ep)
            torch.save({"state_dict": model.state_dict(), "classes": CLASSES,
                        "mean": MEAN, "std": STD, "img": IMG}, out / "best.pt")
            star = "  <- best"
        print(f"[{label} {ep}/{epochs}] loss {run_loss / max(seen, 1):.4f}  "
              f"val_acc {acc:.4f}  macro_f1 {f1:.4f}  {history[-1]['secs']}s{star}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="mobilenetv3")
    ap.add_argument("--batch", type=int, default=64)
    ap.add_argument("--head-epochs", type=int, default=3)
    ap.add_argument("--full-epochs", type=int, default=12)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--quick", action="store_true", help="1+1 epochs, to test the plumbing")
    args = ap.parse_args()
    if args.quick:
        args.head_epochs, args.full_epochs, args.name = 1, 1, args.name + "-quick"

    if not (DATA / "train").exists():
        raise SystemExit("ml/data/ is missing - run prepare_data.py first")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"device: {device} "
          f"({torch.cuda.get_device_name(0) if device.type == 'cuda' else 'cpu'})", flush=True)

    out = RUNS / args.name
    out.mkdir(parents=True, exist_ok=True)
    train_dl, val_dl, counts = loaders(args.batch, args.workers)
    print(f"train {len(train_dl.dataset)} / val {len(val_dl.dataset)} images over {len(CLASSES)} classes", flush=True)

    model = build_model(device)
    history: list[dict] = []
    best = {"f1": -1.0, "acc": 0.0, "phase": "", "epoch": 0}

    # Phase 1: only the new head, so random weights don't wreck the backbone.
    for p in model.features.parameters():
        p.requires_grad = False
    run_epochs(model, train_dl, val_dl, device, args.head_epochs, 2e-3,
               [p for p in model.parameters() if p.requires_grad], "head", history, best, out)

    # Phase 2: everything, gently.
    for p in model.features.parameters():
        p.requires_grad = True
    run_epochs(model, train_dl, val_dl, device, args.full_epochs, 3e-4,
               model.parameters(), "full", history, best, out)

    (out / "history.json").write_text(json.dumps(
        {"best": best, "classes": CLASSES, "train_counts": {CLASSES[k]: v for k, v in counts.items()},
         "history": history}, indent=2))
    print(f"\nbest: macro_f1 {best['f1']:.4f}  val_acc {best['acc']:.4f} "
          f"({best['phase']} epoch {best['epoch']})\nsaved {out / 'best.pt'}", flush=True)


if __name__ == "__main__":
    main()
