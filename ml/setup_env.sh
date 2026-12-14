#!/usr/bin/env bash
# One-time Python environment for training the waste classifier.
set -e
cd "$(dirname "$0")"
PY=C:/Users/Tanu/AppData/Local/Programs/Python/Python312/python.exe
"$PY" -m venv .venv
VPY=.venv/Scripts/python.exe
"$VPY" -m pip install --upgrade pip --quiet
echo "--- installing torch (CUDA 12.4) ---"
"$VPY" -m pip install torch torchvision --index-url https://download.pytorch.org/whl/cu124
echo "--- installing the rest ---"
"$VPY" -m pip install onnx onnxruntime onnxscript pillow numpy scikit-learn tqdm "huggingface_hub[hf_transfer]" pyarrow
echo "--- done ---"
"$VPY" -c "import torch; print('torch', torch.__version__, 'cuda', torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else '')"
