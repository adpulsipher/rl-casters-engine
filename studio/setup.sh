#!/usr/bin/env bash
# RL Career Casters cloud studio: one-time setup on a fresh GPU pod (about 10 minutes).
# Installs ffmpeg, tmux, and a Python environment in /workspace/venv with vLLM + vLLM-Omni
# (the server that runs Fish Audio Drama 3) and the line checker.
set -euo pipefail
cd "$(dirname "$0")"

export HF_HOME=/workspace/hf
mkdir -p /workspace/hf
SETUP_ID=$(cat SETUP_ID 2>/dev/null || echo none)

# 2.6: already done, in the studio's own image (ghcr.io/adpulsipher/rl-casters-studio, built by
# .github/workflows/studio-image.yml from this script): only the link to the environment
if [ -f /opt/venv/.rlcc-setup ] && [ "$(cat /opt/venv/.rlcc-setup)" = "$SETUP_ID" ]; then
  echo "== already set up ($SETUP_ID, from the studio image)"
  ln -sfn /opt/venv /workspace/venv
  grep -q 'HF_HOME=/workspace/hf' ~/.bashrc 2>/dev/null || echo 'export HF_HOME=/workspace/hf' >> ~/.bashrc
  exit 0
fi

echo "== system tools"
if command -v apt-get >/dev/null; then
  apt-get update -qq && apt-get install -y -qq ffmpeg tmux git >/dev/null
fi

echo "== Python environment (/workspace/venv)"
python3 -m pip install -q -U uv
# the environment lives on the pod's local disk (much faster than /workspace); /workspace/venv points to it
if [ ! -x /opt/venv/bin/python ]; then
  uv venv /opt/venv --python 3.12 --seed
fi
ln -sfn /opt/venv /workspace/venv
# shellcheck disable=SC1091
source /workspace/venv/bin/activate

echo "== vLLM and vLLM-Omni (Drama 3 support)"
# Pinned: vLLM-Omni 0.34 dropped Drama 3 (its codec stage needs the retired Model Runner V1).
# 0.32.0 of both is the last release pair that serves it.
export UV_CACHE_DIR=/root/.cache/uv UV_LINK_MODE=copy   # local disk: /workspace is slow for builds
# vLLM 0.32.0's standard build needs a CUDA 13 driver. On an older host (CUDA 12.x, common on
# Community Cloud) it fails with "libcudart.so.13: cannot open shared object file", so use
# vLLM's own CUDA 12.9 build of the same release there.
drv=$(nvidia-smi 2>/dev/null | grep -o 'CUDA Version: [0-9]*' | grep -o '[0-9]*$' || true)
# (the image is built without a GPU, for every host: STUDIO_CUDA=cu129, which runs on CUDA 12.9 and 13 drivers)
if [ "${STUDIO_CUDA:-}" = cu129 ] || { [ -n "$drv" ] && [ "$drv" -lt 13 ]; }; then
  echo "   (driver supports CUDA ${drv:-?}: using vLLM's CUDA 12.9 build)"
  TB=cu129
  B=https://wheels.vllm.ai/0.32.0/cu129/vllm/
  W=$(curl -s "$B" | grep -o 'href="[^"]*manylinux_2_28_x86_64.whl"' | head -1 | sed 's/^href="//; s/"$//')
  case "$W" in http*) ;; /*) W="https://wheels.vllm.ai$W" ;; *) W="$B$W" ;; esac
  uv pip install "$W" --torch-backend cu129
else
  TB=auto
  uv pip install "vllm==0.32.0" --torch-backend auto
fi
rm -rf /root/src/omni-v0.32.0
git clone -q --depth 1 --branch v0.32.0 https://github.com/vllm-project/vllm-omni.git /root/src/omni-v0.32.0
VLLM_OMNI_TARGET_DEVICE=cuda uv pip install /root/src/omni-v0.32.0 --torch-backend "$TB"
# Leave GPU memory for the codec stage and the line checker (the default 0.78 was tuned on a 141 GB H200).
sed -i '0,/gpu_memory_utilization: 0.78/s//gpu_memory_utilization: 0.68/' "$(python -c 'import vllm_omni,os;print(os.path.dirname(vllm_omni.__file__))')/deploy/fish_omni.yaml"

echo "== line checker and audio tools"
uv pip install soundfile scipy requests transformers faster-whisper --torch-backend "$TB"

grep -q 'HF_HOME=/workspace/hf' ~/.bashrc 2>/dev/null || echo 'export HF_HOME=/workspace/hf' >> ~/.bashrc
echo "$SETUP_ID" > /opt/venv/.rlcc-setup

echo
echo "Setup done. In every new terminal, first run:"
echo "  source /workspace/venv/bin/activate"
echo "Then: python studio_cloud.py count"
