FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOME=/home/paradigm \
    XDG_CACHE_HOME=/home/paradigm/.cache \
    HF_HOME=/home/paradigm/.cache/huggingface \
    CLIP_CHECKPOINT_PATH=/app/tinyclip \
    PORT=8000

WORKDIR /app

RUN addgroup --system paradigm && adduser --system --ingroup paradigm paradigm
COPY requirements.txt prepare_model.py ./
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision \
    && pip install --no-cache-dir -r requirements.txt \
    && python prepare_model.py \
    && rm -rf /home/paradigm/.cache/huggingface /root/.cache/huggingface
COPY app.py .

RUN mkdir -p /home/paradigm/.cache && chown -R paradigm:paradigm /app /home/paradigm
USER paradigm

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s --retries=3 \
  CMD python -c "import json,urllib.request; assert json.load(urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4))['status']=='ok'"

CMD ["sh", "-c", "uvicorn app:app --host '' --port ${PORT}"]
