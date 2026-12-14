#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
VPY=./.venv/Scripts/python.exe
"$VPY" train.py --head-epochs 3 --full-epochs 16
echo "=================== EXPORT ==================="
"$VPY" export_onnx.py
echo "=================== EVAL ====================="
"$VPY" eval.py
