# The studio's own image (2.6): the plain PyTorch image with setup.sh already run, so a GPU skips
# the 10-15 minutes of installing vLLM. Built and pushed to ghcr.io/adpulsipher/rl-casters-studio:<SETUP_ID>
# by .github/workflows/studio-image.yml whenever setup.sh changes. The voice model itself isn't
# in here (40 GB): it's downloaded on the GPU, or kept on RunPod storage (Settings).
FROM runpod/pytorch:2.8.0-py3.11-cuda12.8.1-cudnn-devel-ubuntu22.04
COPY setup.sh SETUP_ID /opt/rlcc-setup/
RUN STUDIO_CUDA=cu129 bash /opt/rlcc-setup/setup.sh \
 && test "$(cat /opt/venv/.rlcc-setup)" = "$(cat /opt/rlcc-setup/SETUP_ID)" \
 && rm -rf /root/.cache/uv /root/.cache/pip /root/src /workspace/hf /workspace/venv \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
