"""Score the trained classifier on the held-out test split and write a report.

    python eval.py [--name mobilenetv3]

Reports per-class precision/recall/F1 and a confusion matrix for the PyTorch
checkpoint, checks the exported ONNX files agree with it, and works out the
confidence threshold below which the app should hand over to the vision-LLM.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, transforms
from torchvision.models import mobilenet_v3_large

from taxonomy import CATEGORIES, CLASSES

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
RUNS = HERE / "runs"
# The threshold decides when the phone answers alone and when the photo goes to
# the vision model. Scoring it on bin accuracy is useless here: four categories
# share the dry bin, so bin accuracy is high at every threshold and the sweep
# would always say "never ask for help". Judge it on getting the category right.
TARGET_PRECISION = 0.98
# The test images come from the same public datasets as training. Real photos
# from a resident's kitchen are harder, so the shipped threshold is deliberately
# above the one the sweep suggests; being unsure costs one API call, being
# confidently wrong costs a resident's trust.
SHIPPED_THRESHOLD = 0.72


def load_test(img, mean, std, batch, workers):
    tf = transforms.Compose([
        transforms.Resize(int(img * 1.14)),
        transforms.CenterCrop(img),
        transforms.ToTensor(),
        transforms.Normalize(mean, std),
    ])
    ds = datasets.ImageFolder(DATA / "test", tf)
    if ds.classes != CLASSES:
        raise SystemExit(f"folder classes {ds.classes} != taxonomy {CLASSES}")
    return DataLoader(ds, batch_size=batch, shuffle=False, num_workers=workers, pin_memory=True)


@torch.no_grad()
def torch_probs(model, dl, device):
    model.eval()
    P, Y = [], []
    for x, y in dl:
        with torch.autocast("cuda", enabled=device.type == "cuda"):
            out = model(x.to(device, non_blocking=True))
        P.append(torch.softmax(out.float(), 1).cpu().numpy())
        Y.append(y.numpy())
    return np.concatenate(P), np.concatenate(Y)


def onnx_probs(path, dl):
    import onnxruntime as ort
    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    name = sess.get_inputs()[0].name
    P, Y = [], []
    for x, y in dl:
        P.append(sess.run(None, {name: x.numpy()})[0])
        Y.append(y.numpy())
    return np.concatenate(P), np.concatenate(Y)


def per_class(probs, y):
    pred = probs.argmax(1)
    n = len(CLASSES)
    conf = np.zeros((n, n), dtype=int)
    for t, p in zip(y, pred):
        conf[t, p] += 1
    rows = []
    for i, c in enumerate(CLASSES):
        tp = conf[i, i]
        fp = conf[:, i].sum() - tp
        fn = conf[i, :].sum() - tp
        prec = tp / (tp + fp) if tp + fp else 0.0
        rec = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
        rows.append({"class": c, "bin": CATEGORIES[c][0], "support": int(conf[i].sum()),
                     "precision": prec, "recall": rec, "f1": f1})
    acc = float((pred == y).mean())
    return acc, float(np.mean([r["f1"] for r in rows])), rows, conf


def bin_accuracy(probs, y):
    """What the resident actually sees is a bin, and several categories share
    one. Two dry-waste categories confused with each other still points at the
    right bin, so score that separately."""
    bins = [CATEGORIES[c][0] for c in CLASSES]
    pred_bin = np.array([bins[i] for i in probs.argmax(1)])
    true_bin = np.array([bins[i] for i in y])
    return float((pred_bin == true_bin).mean())


def threshold_sweep(probs, y):
    conf = probs.max(1)
    pred = probs.argmax(1)
    bins = [CATEGORIES[c][0] for c in CLASSES]
    pred_bin = np.array([bins[i] for i in pred])
    true_bin = np.array([bins[i] for i in y])
    out = []
    for t in np.arange(0.30, 0.96, 0.05):
        keep = conf >= t
        n = int(keep.sum())
        out.append({
            "threshold": round(float(t), 2),
            "kept_pct": n / len(y),
            "accuracy_when_kept": float((pred[keep] == y[keep]).mean()) if n else 0.0,
            "bin_accuracy_when_kept": float((pred_bin[keep] == true_bin[keep]).mean()) if n else 0.0,
        })
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="mobilenetv3")
    ap.add_argument("--batch", type=int, default=64)
    ap.add_argument("--workers", type=int, default=4)
    args = ap.parse_args()

    run = RUNS / args.name
    ckpt = torch.load(run / "best.pt", map_location="cpu", weights_only=False)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    model = mobilenet_v3_large(weights=None)
    model.classifier[-1] = nn.Linear(model.classifier[-1].in_features, len(CLASSES))
    model.load_state_dict(ckpt["state_dict"])
    model.to(device)

    dl = load_test(ckpt["img"], ckpt["mean"], ckpt["std"], args.batch, args.workers)
    print(f"test set: {len(dl.dataset)} images\n", flush=True)

    probs, y = torch_probs(model, dl, device)
    acc, mf1, rows, conf = per_class(probs, y)
    bacc = bin_accuracy(probs, y)

    print(f"{'class':12s} {'bin':10s} {'support':>8s} {'prec':>7s} {'recall':>7s} {'f1':>7s}")
    for r in rows:
        print(f"{r['class']:12s} {r['bin']:10s} {r['support']:8d} "
              f"{r['precision']:7.3f} {r['recall']:7.3f} {r['f1']:7.3f}")
    print(f"\ntop-1 accuracy (8 classes) : {acc:.4f}")
    print(f"macro F1                   : {mf1:.4f}")
    print(f"bin accuracy (4 streams)   : {bacc:.4f}")

    print("\nconfusion (rows = true, cols = predicted)")
    print(" " * 12 + "".join(f"{c[:6]:>8s}" for c in CLASSES))
    for i, c in enumerate(CLASSES):
        print(f"{c:12s}" + "".join(f"{v:8d}" for v in conf[i]))

    sweep = threshold_sweep(probs, y)
    print(f"\nconfidence threshold sweep (target category accuracy >= {TARGET_PRECISION})")
    print(f"{'thresh':>7s} {'kept':>8s} {'acc':>8s} {'bin acc':>9s}")
    for s in sweep:
        print(f"{s['threshold']:7.2f} {s['kept_pct']:8.1%} "
              f"{s['accuracy_when_kept']:8.3f} {s['bin_accuracy_when_kept']:9.3f}")
    ok = [s for s in sweep if s["accuracy_when_kept"] >= TARGET_PRECISION]
    chosen = min(ok, key=lambda s: s["threshold"]) if ok else None
    if chosen:
        print(f"\nsweep suggests {chosen['threshold']:.2f}: keeps {chosen['kept_pct']:.0%} on-device at "
              f"{chosen['accuracy_when_kept']:.1%} category accuracy")
    else:
        print("\nno threshold reaches the target - train longer, or lean on the vision model more")
    at = min(sweep, key=lambda s: abs(s["threshold"] - SHIPPED_THRESHOLD))
    print(f"shipped threshold {SHIPPED_THRESHOLD} (classifier.ts): keeps {at['kept_pct']:.0%} on-device at "
          f"{at['accuracy_when_kept']:.1%} category / {at['bin_accuracy_when_kept']:.1%} bin accuracy, "
          f"so about {1 - at['kept_pct']:.0%} of scans reach the vision model")

    report = {"test_images": len(dl.dataset), "top1_accuracy": acc, "macro_f1": mf1,
              "bin_accuracy": bacc, "per_class": rows,
              "confusion": conf.tolist(), "classes": CLASSES,
              "threshold_sweep": sweep,
              "recommended_threshold": chosen["threshold"] if chosen else None,
              "shipped_threshold": SHIPPED_THRESHOLD,
              "onnx": {}}

    for tag, fname in (("fp32", "waste-mobilenetv3.onnx"),
                       ("fp16", "waste-mobilenetv3.fp16.onnx"),
                       ("int8", "waste-mobilenetv3.int8.onnx")):
        p = run / fname
        if not p.exists():
            continue
        oprobs, oy = onnx_probs(p, dl)
        oacc, omf1, _, _ = per_class(oprobs, oy)
        obacc = bin_accuracy(oprobs, oy)
        agree = float((oprobs.argmax(1) == probs.argmax(1)).mean())
        report["onnx"][tag] = {"file": fname, "mb": round(p.stat().st_size / 1e6, 2),
                               "top1_accuracy": oacc, "macro_f1": omf1,
                               "bin_accuracy": obacc, "agreement_with_torch": agree}
        print(f"\nonnx {tag:4s} {p.stat().st_size / 1e6:5.2f} MB  top-1 {oacc:.4f}  "
              f"bin {obacc:.4f}  agrees with torch {agree:.3%}")

    (run / "report.json").write_text(json.dumps(report, indent=2))
    print(f"\nwrote {run / 'report.json'}")


if __name__ == "__main__":
    main()
