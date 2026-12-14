"""Build the training set for the SegreGate waste classifier.

Downloads three public datasets, folds their labels into our eight categories,
drops near-duplicates (the sets overlap), and writes a stratified
train/val/test ImageFolder tree to ml/data/.

    python prepare_data.py

Re-running is cheap: downloads, extractions and the staged parquet images are
cached under ml/.cache/. Only paths are held in memory, never decoded images.
"""
import hashlib
import io
import json
import random
import shutil
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image

from taxonomy import CLASSES, KAGGLE12, TRASHNET, VIOLA77

HERE = Path(__file__).resolve().parent
CACHE = HERE / ".cache"
OUT = HERE / "data"
SEED = 1601
SPLITS = ("train", "val", "test")
FRACTIONS = (0.70, 0.15, 0.15)
MIN_SIDE = 32     # smaller than this is a thumbnail, not a photo
# One source contributes ~7.3k cloth and shoe photos, four times any other
# category. Left alone it would be 39% of the set, and a headline accuracy
# number would mostly measure how well the model spots a shoe.
MAX_PER_CLASS = 2500
LONG_SIDE = 512   # cap on disk; training resizes to 224 anyway
EXTS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}

KAGGLE12_URL = "https://huggingface.co/datasets/UdaraChamidu/Garbage-Classification-with-12-classes/resolve/main/garbage_classification.zip"
TRASHNET_URL = "https://huggingface.co/datasets/garythung/trashnet/resolve/main/dataset-resized.zip"
VIOLA77_URL = "https://huggingface.co/api/datasets/viola77data/recycling-dataset/parquet/default/train/0.parquet"


def log(*a):
    print(*a, flush=True)


def download(url: str, dest: Path) -> Path:
    if dest.exists() and dest.stat().st_size > 0:
        log(f"  cached  {dest.name} ({dest.stat().st_size / 1e6:.0f} MB)")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    log(f"  getting {dest.name} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "segregate-training/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("content-length") or 0)
        done, step = 0, max(int(total) // 10, 1) if total else 0
        nxt = step
        while chunk := r.read(1 << 20):
            f.write(chunk)
            done += len(chunk)
            if step and done >= nxt:
                log(f"    {done / 1e6:.0f}/{total / 1e6:.0f} MB")
                nxt += step
    tmp.replace(dest)
    log(f"  got     {dest.name} ({dest.stat().st_size / 1e6:.0f} MB)")
    return dest


def unzip(path: Path, into: Path) -> Path:
    marker = into / ".complete"
    if marker.exists():
        log(f"  cached  {into.name}/ extracted")
        return into
    if into.exists():
        shutil.rmtree(into)
    into.mkdir(parents=True, exist_ok=True)
    log(f"  unzipping {path.name} ...")
    with zipfile.ZipFile(path) as z:
        z.extractall(into)
    marker.touch()
    return into


def stage_parquet(path: Path, into: Path) -> Path:
    """Write the parquet's images out as plain files, one folder per class, so
    the rest of the pipeline only ever deals with paths."""
    marker = into / ".complete"
    if marker.exists():
        log(f"  cached  {into.name}/ staged")
        return into
    if into.exists():
        shutil.rmtree(into)
    into.mkdir(parents=True, exist_ok=True)

    import pyarrow.parquet as pq
    pf = pq.ParquetFile(path)
    schema = pf.schema_arrow
    cols = schema.names
    img_col = next((c for c in cols if c in ("image", "img")), None)
    lbl_col = next((c for c in cols if c in ("label", "labels", "class")), None)
    if img_col is None or lbl_col is None:
        raise SystemExit(f"parquet {path.name}: expected image+label columns, saw {cols}")

    names = None
    hf = (schema.metadata or {}).get(b"huggingface")
    if hf:
        feat = json.loads(hf.decode()).get("info", {}).get("features", {}).get(lbl_col, {})
        names = feat.get("names")
    if not names:
        raise SystemExit(f"parquet {path.name}: no class names in metadata")

    n = 0
    for batch in pf.iter_batches(batch_size=128, columns=[img_col, lbl_col]):
        for img, lbl in zip(batch[img_col].to_pylist(), batch[lbl_col].to_pylist()):
            raw = img.get("bytes") if isinstance(img, dict) else img
            if not raw:
                continue
            d = into / str(names[lbl])
            d.mkdir(parents=True, exist_ok=True)
            # Keep the original bytes; the shared loader validates them later.
            (d / f"{n:05d}.jpg").write_bytes(raw)
            n += 1
    marker.touch()
    log(f"  staged  {n} images from {path.name}")
    return into


def index_folder(root: Path, mapping: dict, source: str, found: list, seen: set, stats: Counter):
    """Record (category, path) for every usable image, skipping near-duplicates."""
    for p in sorted(root.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in EXTS:
            continue
        cat = mapping.get(p.parent.name.strip().lower())
        if cat is None:
            stats[f"{source} | unmapped folder '{p.parent.name}'"] += 1
            continue
        try:
            with Image.open(p) as im:
                im.load()
                if min(im.size) < MIN_SIDE:
                    stats[f"{source} | too small"] += 1
                    continue
                # Hash a tiny grayscale thumbnail, so the same photo re-encoded in
                # two datasets counts once. trashnet images do reappear in Kaggle.
                h = hashlib.sha1(im.convert("L").resize((16, 16), Image.BILINEAR).tobytes()).hexdigest()
        except Exception:
            stats[f"{source} | unreadable"] += 1
            continue
        if h in seen:
            stats[f"{source} | duplicate"] += 1
            continue
        seen.add(h)
        found.append((cat, p))
        stats[f"{source} | {cat}"] += 1


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    found: list[tuple[str, Path]] = []
    seen: set[str] = set()
    stats: Counter = Counter()

    log("Kaggle 12-class set")
    k = unzip(download(KAGGLE12_URL, CACHE / "garbage_classification.zip"), CACHE / "kaggle12")
    index_folder(k, KAGGLE12, "kaggle12", found, seen, stats)

    log("viola77 recycling set")
    v = stage_parquet(download(VIOLA77_URL, CACHE / "viola77.parquet"), CACHE / "viola77")
    index_folder(v, VIOLA77, "viola77", found, seen, stats)

    log("trashnet")
    t = unzip(download(TRASHNET_URL, CACHE / "dataset-resized.zip"), CACHE / "trashnet")
    index_folder(t, TRASHNET, "trashnet", found, seen, stats)

    log("\n--- source breakdown ---")
    for key in sorted(stats):
        log(f"  {key:46s} {stats[key]}")

    by_cat: dict[str, list[Path]] = defaultdict(list)
    for cat, p in found:
        by_cat[cat].append(p)
    missing = [c for c in CLASSES if not by_cat.get(c)]
    if missing:
        raise SystemExit(f"no images for {missing} - fix the taxonomy before training")

    if OUT.exists():
        shutil.rmtree(OUT)
    rng = random.Random(SEED)
    counts: dict[str, Counter] = defaultdict(Counter)
    for cat in CLASSES:
        paths = by_cat[cat]
        rng.shuffle(paths)
        if len(paths) > MAX_PER_CLASS:
            log(f"  capping {cat}: {len(paths)} -> {MAX_PER_CLASS}")
            paths = paths[:MAX_PER_CLASS]
        n = len(paths)
        a, b = int(n * FRACTIONS[0]), int(n * FRACTIONS[0]) + int(n * FRACTIONS[1])
        for split, chunk in zip(SPLITS, (paths[:a], paths[a:b], paths[b:])):
            d = OUT / split / cat
            d.mkdir(parents=True, exist_ok=True)
            for i, src in enumerate(chunk):
                with Image.open(src) as im:
                    im = im.convert("RGB")
                    im.thumbnail((LONG_SIDE, LONG_SIDE), Image.LANCZOS)
                    im.save(d / f"{cat}_{i:05d}.jpg", "JPEG", quality=92)
            counts[split][cat] = len(chunk)

    log("\n--- final dataset ---")
    log(f"{'category':14s}" + "".join(f"{s:>8s}" for s in SPLITS) + f"{'total':>8s}")
    for cat in CLASSES:
        row = [counts[s][cat] for s in SPLITS]
        log(f"{cat:14s}" + "".join(f"{v:8d}" for v in row) + f"{sum(row):8d}")
    tot = [sum(counts[s].values()) for s in SPLITS]
    log(f"{'ALL':14s}" + "".join(f"{v:8d}" for v in tot) + f"{sum(tot):8d}")
    log(f"\nwritten to {OUT}")


if __name__ == "__main__":
    sys.exit(main())
