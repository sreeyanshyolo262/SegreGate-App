#!/usr/bin/env bash
# Pre-fetch the raw datasets into ml/.cache/ so prepare_data.py finds them cached.
set -e
cd "$(dirname "$0")/.cache"
dl () { # url, filename
  if [ -s "$2" ]; then echo "cached $2"; return; fi
  echo "getting $2 ..."
  curl -sL --retry 3 --retry-delay 5 --max-time 1800 -o "$2.part" "$1"
  mv "$2.part" "$2"
  echo "got $2 ($(stat -c %s "$2") bytes)"
}
dl "https://huggingface.co/datasets/UdaraChamidu/Garbage-Classification-with-12-classes/resolve/main/garbage_classification.zip" garbage_classification.zip
dl "https://huggingface.co/datasets/garythung/trashnet/resolve/main/dataset-resized.zip" dataset-resized.zip
dl "https://huggingface.co/api/datasets/viola77data/recycling-dataset/parquet/default/train/0.parquet" viola77.parquet
echo "--- all datasets cached ---"
ls -la
