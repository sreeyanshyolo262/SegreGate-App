# Training the SegreGate photo classifier

A MobileNetV3-Large fine-tuned on eight waste categories, exported to ONNX so it
runs on the resident's own phone. Everything here is reproducible from scratch
on one machine; the only thing committed to the repo is the exported model under
`resident-web/public/model/`.

## What it classifies

| Category | Stream shown to the resident |
|---|---|
| `food_waste` | wet |
| `paper` | dry |
| `plastic` | dry |
| `glass` | dry |
| `metal` | dry |
| `textile` | dry (society donation drive) |
| `e_waste` | hazardous |
| `sanitary` | reject |

The set is in [`taxonomy.py`](taxonomy.py). Every category is backed by real
images in the public datasets below — a category with no training data would
just be a confident lie.

## Results

Measured on 2,080 held-out images (`eval.py`, full output in `runs/<name>/report.json`):

```
top-1 accuracy (8 classes) : 0.9394
macro F1                   : 0.9390
bin accuracy (4 streams)   : 0.9827
```

Per-class F1 ranges from 0.874 (metal) to 0.991 (textile). The commonest
confusion is plastic against metal and paper, which all land in the dry bin
anyway — hence the gap between 93.9% category accuracy and 98.3% bin accuracy.

Export variants, all scored the same way:

| Variant | Size | Top-1 | Agreement with PyTorch |
|---|---|---|---|
| fp32 | 16.84 MB | 0.9389 | 99.95% |
| **fp16 (shipped)** | **8.45 MB** | **0.9385** | **99.86%** |
| int8 (static, calibrated) | 4.72 MB | 0.6269 | 63.70% |

int8 is not usable: MobileNetV3's hard-swish activations quantise badly, and
calibrated static quantisation did no better than dynamic. fp16 costs four
hundredths of a point for half the bytes.

## The confidence threshold

`resident-web/src/classifier.ts` hands a photo to the vision LLM below **0.72**.
On the test set that keeps 87% of scans on the phone at 98.7% category accuracy.
The sweep in `eval.py` suggests 0.65 would clear the same bar, but the test
images come from the same public datasets as training; a photo taken in a
resident's kitchen is harder, so the shipped value is deliberately stricter.

## Running it

```bash
bash setup_env.sh          # venv + PyTorch (CUDA 12.4) + ONNX tooling, once
.venv/Scripts/python prepare_data.py     # download, dedupe, split  (~380 MB)
.venv/Scripts/python train.py            # ~8 min on an RTX 4060
.venv/Scripts/python export_onnx.py --use fp16
.venv/Scripts/python eval.py
```

`export_onnx.py` copies the chosen variant and `labels.json` into
`resident-web/public/model/`. Run `eval.py` after any change to the variant: it
is the only thing standing between a smaller file and a worse answer.

On a machine without an NVIDIA GPU everything still runs on CPU, just slower.
`train.py --quick` does one epoch of each phase to check the plumbing.

## Data

Three public datasets, folded into the eight categories above:

- [UdaraChamidu/Garbage-Classification-with-12-classes](https://huggingface.co/datasets/UdaraChamidu/Garbage-Classification-with-12-classes) — the backbone
- [viola77data/recycling-dataset](https://huggingface.co/datasets/viola77data/recycling-dataset) — everyday packaging variety
- [garythung/trashnet](https://huggingface.co/datasets/garythung/trashnet)

They overlap, so `prepare_data.py` hashes a 16×16 thumbnail of every image and
drops repeats before splitting — 2,358 trashnet images turned out to be already
present in the Kaggle set, and leaving them in would have leaked test images
into training. One source contributes 7.3k cloth and shoe photos, four times any
other category, so each category is capped at 2,500. The result is 13,821 images
split 70/15/15.

Nothing here is downloaded at run time by the app; the datasets are only needed
to retrain.
