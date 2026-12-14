"""Export the trained classifier to ONNX for on-device use in the browser.

    python export_onnx.py [--name mobilenetv3]

Writes an fp32 and a uint8-quantised ONNX file plus labels.json, then copies the
pair the web app should ship into resident-web/public/model/. eval.py measures
both so the smaller one is only chosen if it actually holds up.
"""
import argparse
import json
import shutil
from pathlib import Path

import torch
import torch.nn as nn
from torchvision.models import mobilenet_v3_large

from taxonomy import CATEGORIES, CLASSES

def calibration_batches(ckpt, count=200):
    """A few hundred real training images, preprocessed exactly as at inference.
    Static quantisation needs these to pick sensible activation ranges."""
    from torch.utils.data import DataLoader
    from torchvision import datasets, transforms

    img = ckpt["img"]
    tf = transforms.Compose([
        transforms.Resize(int(img * 1.14)),
        transforms.CenterCrop(img),
        transforms.ToTensor(),
        transforms.Normalize(ckpt["mean"], ckpt["std"]),
    ])
    ds = datasets.ImageFolder(Path(__file__).resolve().parent / "data" / "train", tf)
    step = max(len(ds) // count, 1)
    subset = torch.utils.data.Subset(ds, list(range(0, len(ds), step))[:count])
    return [{"image": x.numpy()} for x, _ in DataLoader(subset, batch_size=1)]


HERE = Path(__file__).resolve().parent
RUNS = HERE / "runs"
WEB = HERE.parent / "resident-web" / "public" / "model"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", default="mobilenetv3")
    ap.add_argument("--no-copy", action="store_true", help="skip copying into resident-web")
    ap.add_argument("--use", choices=["fp32", "fp16", "int8"], default="fp32",
                    help="which variant the web app should ship (default fp32)")
    args = ap.parse_args()

    run = RUNS / args.name
    ckpt_path = run / "best.pt"
    if not ckpt_path.exists():
        raise SystemExit(f"{ckpt_path} is missing - run train.py first")

    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    if ckpt["classes"] != CLASSES:
        raise SystemExit(f"checkpoint classes {ckpt['classes']} != taxonomy {CLASSES}")

    model = mobilenet_v3_large(weights=None)
    model.classifier[-1] = nn.Linear(model.classifier[-1].in_features, len(CLASSES))
    model.load_state_dict(ckpt["state_dict"])
    model.eval()

    # Softmax goes inside the graph so the browser gets probabilities directly.
    exported = nn.Sequential(model, nn.Softmax(dim=1)).eval()

    img = ckpt["img"]
    dummy = torch.randn(1, 3, img, img)
    fp32 = run / "waste-mobilenetv3.onnx"
    torch.onnx.export(
        exported, dummy, fp32,
        input_names=["image"], output_names=["probs"],
        dynamic_axes={"image": {0: "batch"}, "probs": {0: "batch"}},
        opset_version=17, do_constant_folding=True,
    )
    print(f"fp32      {fp32.name}  {fp32.stat().st_size / 1e6:.2f} MB")

    # Half precision: the usual win for a conv net on the web. Roughly half the
    # bytes for a fraction of a point of accuracy.
    fp16 = run / "waste-mobilenetv3.fp16.onnx"
    try:
        import onnx
        from onnxconverter_common import float16
        onnx.save(float16.convert_float_to_float16(onnx.load(str(fp32)), keep_io_types=True), str(fp16))
        print(f"fp16      {fp16.name}  {fp16.stat().st_size / 1e6:.2f} MB")
    except Exception as e:
        fp16 = None
        print(f"fp16      skipped ({e})")

    # Static int8, calibrated on real training images. Dynamic quantisation is
    # what the first attempt used and it cost 17 points of accuracy on this
    # model, so the calibrated version is measured before anything ships.
    int8 = run / "waste-mobilenetv3.int8.onnx"
    try:
        from onnxruntime.quantization import CalibrationDataReader, QuantFormat, QuantType, quantize_static
        from onnxruntime.quantization.shape_inference import quant_pre_process

        class Calib(CalibrationDataReader):
            def __init__(self, batches):
                self.it = iter(batches)

            def get_next(self):
                return next(self.it, None)

        prepped = run / "_prepped.onnx"
        quant_pre_process(str(fp32), str(prepped), skip_symbolic_shape=True)
        quantize_static(
            str(prepped), str(int8), Calib(calibration_batches(ckpt)),
            quant_format=QuantFormat.QDQ, per_channel=True,
            activation_type=QuantType.QUInt8, weight_type=QuantType.QInt8,
        )
        prepped.unlink(missing_ok=True)
        print(f"int8      {int8.name}  {int8.stat().st_size / 1e6:.2f} MB")
    except Exception as e:
        int8 = None
        print(f"int8      skipped ({e})")

    labels = {
        "model": "mobilenet_v3_large",
        "input": {"name": "image", "size": img, "mean": ckpt["mean"], "std": ckpt["std"],
                  "layout": "NCHW", "range": "0-1 before normalise"},
        "output": {"name": "probs", "note": "softmax already applied in the graph"},
        "classes": [
            {"id": c, "label": CATEGORIES[c][1], "bin": CATEGORIES[c][0], "note": CATEGORIES[c][2]}
            for c in CLASSES
        ],
    }
    (run / "labels.json").write_text(json.dumps(labels, indent=2))
    print(f"labels    labels.json  ({len(CLASSES)} classes)")

    if not args.no_copy:
        WEB.mkdir(parents=True, exist_ok=True)
        shutil.copy2(run / "labels.json", WEB / "labels.json")
        # fp32 is the safe default. eval.py measures every variant and prints
        # which one to ship; pass --use to copy that one instead of guessing.
        chosen = {"fp32": fp32, "fp16": fp16, "int8": int8}.get(args.use) or fp32
        shutil.copy2(chosen, WEB / "waste-classifier.onnx")
        print(f"\ncopied {chosen.name} ({chosen.stat().st_size / 1e6:.2f} MB) -> {WEB / 'waste-classifier.onnx'}")
        print("run eval.py to confirm this variant holds its accuracy before shipping it")


if __name__ == "__main__":
    main()
