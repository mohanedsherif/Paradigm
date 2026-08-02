FROM node:22.22.0-bookworm-slim

ENV NODE_ENV=production \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/paradigm-venv/bin:$PATH \
    YOLO_PYTHON_EXECUTABLE=/opt/paradigm-venv/bin/python \
    YOLO_SCRIPT_PATH=/app/AI_models/yolo/model.py \
    YOLO_WEIGHTS_PATH=/opt/paradigm-models/yoloe-26s-seg.pt \
    GROUNDING_DINO_MODEL_PATH=/opt/paradigm-models/grounding-dino-base \
    YOLO_DEVICE=auto \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

WORKDIR /app

RUN apt-get update \
    && apt-get install --yes --no-install-recommends python3 python3-venv ca-certificates libglib2.0-0 libgl1 \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/paradigm-venv

COPY package.json package-lock.json ./
COPY backend/package.json backend/package.json
COPY frontend/package.json frontend/package.json
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY AI_models/yolo/requirements.txt /tmp/yolo-requirements.txt
ARG PYTORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir --index-url "$PYTORCH_INDEX_URL" --extra-index-url https://pypi.org/simple \
      torch==2.13.0+cpu torchvision==0.28.0+cpu \
    && pip install --no-cache-dir --requirement /tmp/yolo-requirements.txt \
    && rm /tmp/yolo-requirements.txt

COPY AI_models/yolo/model-artifacts.json AI_models/yolo/prepare_models.py /tmp/model-packager/
ARG YOLO_MODEL_ARTIFACT_URL
RUN YOLO_MODEL_ARTIFACT_URL="$YOLO_MODEL_ARTIFACT_URL" \
    HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0 \
    python /tmp/model-packager/prepare_models.py \
      --manifest /tmp/model-packager/model-artifacts.json \
      --model-dir /opt/paradigm-models \
    && rm -rf /tmp/model-packager /root/.cache

COPY . .

RUN install -d -o node -g node \
      /app/AI_models/yolo/.ultralytics \
      /app/AI_models/yolo/.matplotlib \
      /app/AI_models/yolo/.torch \
      /app/AI_models/yolo/.hf-cache

USER node

CMD ["npm", "run", "worker:media-embeddings"]
