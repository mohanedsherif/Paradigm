import base64
import binascii
import ipaddress
import logging
import os
import secrets
import socket
from contextlib import nullcontext
from io import BytesIO
from typing import List
from urllib.parse import urljoin, urlparse

import requests
import torch
from fastapi import Depends, FastAPI, Header, HTTPException
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field, model_validator
from transformers import CLIPModel, CLIPProcessor


MODEL_NAME = os.getenv("CLIP_MODEL", "TinyCLIP-ViT-8M-16-Text-3M-YFCC15M")
PRETRAINED = os.getenv("CLIP_PRETRAINED", "wkcn")
MODEL_ID = os.getenv("CLIP_MODEL_ID", "wkcn/TinyCLIP-ViT-8M-16-Text-3M-YFCC15M")
MODEL_PROVIDER = os.getenv("CLIP_MODEL_PROVIDER", "tinyclip")
PRECISION = os.getenv("CLIP_PRECISION", "fp32")
CHECKPOINT_PATH = os.getenv("CLIP_CHECKPOINT_PATH", "")
EMBEDDING_SPACE = os.getenv("CLIP_EMBEDDING_SPACE", f"{MODEL_NAME}:{PRETRAINED}")
EXPECTED_DIMENSIONS = int(os.getenv("CLIP_EMBEDDING_DIMENSIONS", "768"))
API_KEY = os.getenv("EMBEDDING_API_KEY", "")
ALLOW_UNAUTHENTICATED = os.getenv("ALLOW_UNAUTHENTICATED_EMBEDDING", "false").lower() == "true"
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_BYTES", str(25 * 1024 * 1024)))
MAX_IMAGE_PIXELS = int(os.getenv("MAX_IMAGE_PIXELS", "100000000"))
REQUEST_TIMEOUT = float(os.getenv("IMAGE_REQUEST_TIMEOUT", "30"))
BATCH_SIZE = max(1, int(os.getenv("EMBEDDING_BATCH_SIZE", "16")))
MAX_TEXT_LENGTH = int(os.getenv("MAX_TEXT_LENGTH", "2000"))
MAX_REDIRECTS = 5
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_HOST_SUFFIXES = tuple(
    value.strip().lower().lstrip("*")
    for value in os.getenv(
        "ALLOWED_IMAGE_HOST_SUFFIXES",
        ".sharepoint.com,.1drv.com,.files.1drv.com,.storage.live.com",
    ).split(",")
    if value.strip()
)
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"

logging.basicConfig(level=logging.INFO, format="%(message)s")
logger = logging.getLogger("clip-embedding-service")

if not API_KEY and not ALLOW_UNAUTHENTICATED:
    # Fail fast rather than silently accepting requests unauthenticated or
    # soft-failing every request with 503 once traffic arrives. Mirrors the
    # verifyServiceStartup() fail-fast pattern used by the Node services
    # (shared/backend/config/startup.js) for the same class of misconfiguration.
    raise RuntimeError(
        "FATAL: EMBEDDING_API_KEY is required. Set EMBEDDING_API_KEY, or set "
        "ALLOW_UNAUTHENTICATED_EMBEDDING=true for local development only. "
        "Embedding service startup aborted."
    )

logger.info(
    "CLIP service starting service=clip model=%s pretrained=%s device=%s "
    "precision=%s authentication=%s",
    MODEL_NAME,
    PRETRAINED,
    DEVICE,
    PRECISION,
    "enabled" if API_KEY else "disabled(dev-only)",
)
if DEVICE == "cpu":
    logger.warning(
        "CLIP service starting service=clip event=cpu_fallback "
        "reason=no_cuda_device_available impact=slower_inference"
    )

MODEL_TORCH_DTYPE = torch.bfloat16 if PRECISION == "bf16" else torch.float16 if PRECISION == "fp16" else torch.float32
model_source = CHECKPOINT_PATH or MODEL_ID
model = CLIPModel.from_pretrained(
    model_source,
    torch_dtype=MODEL_TORCH_DTYPE,
    local_files_only=bool(CHECKPOINT_PATH),
)
processor = CLIPProcessor.from_pretrained(model_source, local_files_only=bool(CHECKPOINT_PATH))
model = model.to(DEVICE)
model.eval()
MODEL_DTYPE = next(model.parameters()).dtype


def encode_text_features(inputs: dict[str, torch.Tensor]) -> torch.Tensor:
    output = model.text_model(
        input_ids=inputs["input_ids"],
        attention_mask=inputs.get("attention_mask"),
    )
    return model.text_projection(output.pooler_output)


def encode_image_features(pixel_values: torch.Tensor) -> torch.Tensor:
    output = model.vision_model(pixel_values=pixel_values)
    return model.visual_projection(output.pooler_output)


def inference_context():
    if DEVICE == "cuda":
        return torch.autocast(device_type="cuda", dtype=torch.float16)
    return nullcontext()


def normalize_tensor(vectors: torch.Tensor) -> torch.Tensor:
    norms = vectors.norm(dim=-1, keepdim=True)
    if torch.any(~torch.isfinite(norms)) or torch.any(norms <= 0):
        raise RuntimeError("Embedding model produced an invalid vector norm.")
    return (vectors / norms).float()


with torch.inference_mode(), inference_context():
    _probe = processor(text=["dimension probe"], return_tensors="pt", padding=True)
    _probe = {key: value.to(DEVICE) for key, value in _probe.items()}
    _dimension_probe = encode_text_features(_probe)
ACTUAL_DIMENSIONS = int(_dimension_probe.shape[-1])
del _dimension_probe, _probe
if ACTUAL_DIMENSIONS > EXPECTED_DIMENSIONS:
    raise RuntimeError(
        f"Embedding dimension mismatch: model produced {ACTUAL_DIMENSIONS}, but "
        f"CLIP_EMBEDDING_DIMENSIONS only allows {EXPECTED_DIMENSIONS}."
    )


app = FastAPI(
    title="Paradigm CLIP Embedding Service",
    description="Authenticated OpenCLIP image and text embedding API.",
    version="2.0.0",
)


class TextRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT_LENGTH)


class TextBatchRequest(BaseModel):
    texts: List[str] = Field(min_length=1, max_length=BATCH_SIZE)


class ImageRequest(BaseModel):
    imageUrl: str | None = None
    imageBase64: str | None = None
    mimeType: str | None = None

    @model_validator(mode="after")
    def exactly_one_source(self):
        if bool(self.imageUrl) == bool(self.imageBase64):
            raise ValueError("Provide exactly one of imageUrl or imageBase64.")
        return self


class ImageBatchRequest(BaseModel):
    imageUrls: List[str] = Field(min_length=1, max_length=BATCH_SIZE)


def verify_api_key(
    x_api_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    if not API_KEY:
        if ALLOW_UNAUTHENTICATED:
            return
        raise HTTPException(status_code=503, detail="Embedding API authentication is not configured.")
    bearer = authorization[7:].strip() if authorization and authorization.lower().startswith("bearer ") else None
    supplied = x_api_key or bearer
    if not supplied or not secrets.compare_digest(supplied, API_KEY):
        raise HTTPException(status_code=401, detail="Invalid or missing API key.")


def model_metadata():
    return {
        "modelName": MODEL_PROVIDER,
        "architecture": MODEL_NAME,
        "pretrained": PRETRAINED,
        "modelVersion": f"{MODEL_NAME}:{PRETRAINED}",
        "embeddingSpace": EMBEDDING_SPACE,
        "dimensions": EXPECTED_DIMENSIONS,
        "modelDimensions": ACTUAL_DIMENSIONS,
        "device": DEVICE,
        "precision": str(MODEL_DTYPE).removeprefix("torch."),
    }


def is_allowed_host(hostname: str) -> bool:
    hostname = hostname.lower().rstrip(".")
    return any(hostname == suffix.lstrip(".") or hostname.endswith(suffix) for suffix in ALLOWED_HOST_SUFFIXES)


def validate_public_https_url(url: str) -> str:
    try:
        parsed = urlparse(url)
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError
        if not is_allowed_host(parsed.hostname):
            raise HTTPException(status_code=400, detail="Image URL host is not approved.")
        addresses = {item[4][0] for item in socket.getaddrinfo(parsed.hostname, 443, type=socket.SOCK_STREAM)}
        if not addresses:
            raise ValueError
        for address in addresses:
            ip = ipaddress.ip_address(address)
            if not ip.is_global:
                raise HTTPException(status_code=400, detail="Image URL resolves to a non-public address.")
        return url
    except HTTPException:
        raise
    except (OSError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid HTTPS image URL.")


def decode_image(content: bytes, declared_mime_type: str | None = None) -> Image.Image:
    mime_type = str(declared_mime_type or "").split(";", 1)[0].lower()
    if mime_type and mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported image MIME type.")
    if not content:
        raise HTTPException(status_code=400, detail="Image is empty.")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds maximum size.")
    try:
        Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
        image = Image.open(BytesIO(content))
        image.verify()
        image = Image.open(BytesIO(content))
        if image.format not in {"JPEG", "PNG", "WEBP"}:
            raise HTTPException(status_code=415, detail="Unsupported decoded image format.")
        return image.convert("RGB")
    except HTTPException:
        raise
    except (Image.DecompressionBombError, UnidentifiedImageError, OSError, SyntaxError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid or unsafe image file.")


def download_image(url: str) -> Image.Image:
    current_url = validate_public_https_url(url)
    session = requests.Session()
    try:
        for _ in range(MAX_REDIRECTS + 1):
            response = session.get(
                current_url,
                timeout=(5, REQUEST_TIMEOUT),
                stream=True,
                allow_redirects=False,
                headers={"User-Agent": "ParadigmEmbeddingService/2.0"},
            )
            if response.is_redirect:
                location = response.headers.get("location")
                response.close()
                if not location:
                    raise HTTPException(status_code=400, detail="Invalid image redirect.")
                current_url = validate_public_https_url(urljoin(current_url, location))
                continue
            response.raise_for_status()
            mime_type = response.headers.get("content-type", "").split(";", 1)[0].lower()
            if mime_type not in ALLOWED_MIME_TYPES:
                raise HTTPException(status_code=415, detail="URL did not return a supported image.")
            content = bytearray()
            for chunk in response.iter_content(chunk_size=1024 * 1024):
                content.extend(chunk)
                if len(content) > MAX_IMAGE_BYTES:
                    raise HTTPException(status_code=413, detail="Image exceeds maximum size.")
            return decode_image(bytes(content), mime_type)
        raise HTTPException(status_code=400, detail="Too many image redirects.")
    except HTTPException:
        raise
    except requests.RequestException:
        raise HTTPException(status_code=502, detail="Unable to retrieve image from approved storage.")
    finally:
        session.close()


def decode_base64_image(value: str, mime_type: str | None) -> Image.Image:
    if mime_type and mime_type.split(";", 1)[0].lower() not in ALLOWED_MIME_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported image MIME type.")
    if len(value) > ((MAX_IMAGE_BYTES + 2) // 3) * 4 + 16:
        raise HTTPException(status_code=413, detail="Image exceeds maximum size.")
    try:
        content = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="Invalid base64 image.")
    return decode_image(content, mime_type)


def tensor_to_list(vector: torch.Tensor) -> list[float]:
    vector = vector.detach().cpu().float()
    if ACTUAL_DIMENSIONS < EXPECTED_DIMENSIONS:
        vector = torch.nn.functional.pad(vector, (0, EXPECTED_DIMENSIONS - ACTUAL_DIMENSIONS))
    return vector.tolist()


def run_with_oom_split(items, encode):
    try:
        return encode(items)
    except torch.cuda.OutOfMemoryError:
        if DEVICE != "cuda" or len(items) <= 1:
            if DEVICE == "cuda":
                torch.cuda.empty_cache()
            raise HTTPException(status_code=503, detail="GPU capacity is temporarily unavailable.")
        torch.cuda.empty_cache()
        midpoint = len(items) // 2
        return torch.cat(
            [run_with_oom_split(items[:midpoint], encode), run_with_oom_split(items[midpoint:], encode)],
            dim=0,
        )


def create_text_embeddings(texts: List[str]) -> torch.Tensor:
    clean_texts = [" ".join(str(text).split()) for text in texts]
    if any(not text or len(text) > MAX_TEXT_LENGTH for text in clean_texts):
        raise HTTPException(status_code=400, detail="Text cannot be empty or exceed the configured limit.")

    def encode(batch_texts):
        inputs = processor(text=batch_texts, return_tensors="pt", padding=True, truncation=True)
        inputs = {key: value.to(DEVICE) for key, value in inputs.items()}
        with torch.inference_mode(), inference_context():
            return normalize_tensor(encode_text_features(inputs))

    return run_with_oom_split(clean_texts, encode)


def create_image_embeddings(images: List[Image.Image]) -> torch.Tensor:
    def encode(batch_images):
        inputs = processor(images=batch_images, return_tensors="pt")
        pixels = inputs["pixel_values"].to(device=DEVICE, dtype=MODEL_DTYPE)
        try:
            with torch.inference_mode(), inference_context():
                return normalize_tensor(encode_image_features(pixels))
        finally:
            del pixels

    return run_with_oom_split(images, encode)


@app.get("/health")
def health():
    result = {"status": "ok", **model_metadata()}
    if DEVICE == "cuda":
        props = torch.cuda.get_device_properties(0)
        result.update(
            {
                "gpuName": torch.cuda.get_device_name(0),
                "vramTotalGB": round(props.total_memory / 1024**3, 2),
                "vramAllocatedMB": round(torch.cuda.memory_allocated(0) / 1024**2, 2),
            }
        )
    return result


@app.get("/gpu", dependencies=[Depends(verify_api_key)])
def gpu_information():
    if DEVICE != "cuda":
        return {"cuda": False, "device": "cpu", **model_metadata()}
    props = torch.cuda.get_device_properties(0)
    return {
        "cuda": True,
        "gpuName": torch.cuda.get_device_name(0),
        "vramTotalGB": round(props.total_memory / 1024**3, 2),
        "vramAllocatedMB": round(torch.cuda.memory_allocated(0) / 1024**2, 2),
        "vramReservedMB": round(torch.cuda.memory_reserved(0) / 1024**2, 2),
        **model_metadata(),
    }


@app.post("/embed-text", dependencies=[Depends(verify_api_key)])
def embed_text(request: TextRequest):
    embedding = tensor_to_list(create_text_embeddings([request.text])[0])
    return {"embedding": embedding, **model_metadata()}


@app.post("/embed-text-batch", dependencies=[Depends(verify_api_key)])
def embed_text_batch(request: TextBatchRequest):
    embeddings = [tensor_to_list(vector) for vector in create_text_embeddings(request.texts)]
    return {"count": len(embeddings), "embeddings": embeddings, **model_metadata()}


@app.post("/embed-image", dependencies=[Depends(verify_api_key)])
def embed_image(request: ImageRequest):
    image = download_image(request.imageUrl) if request.imageUrl else decode_base64_image(
        request.imageBase64 or "", request.mimeType
    )
    try:
        embedding = tensor_to_list(create_image_embeddings([image])[0])
    finally:
        image.close()
    return {"embedding": embedding, **model_metadata()}


@app.post("/embed-image-batch", dependencies=[Depends(verify_api_key)])
def embed_image_batch(request: ImageBatchRequest):
    images = [download_image(url) for url in request.imageUrls]
    try:
        vectors = create_image_embeddings(images)
        results = [
            {"imageUrl": url, "embedding": tensor_to_list(vector)}
            for url, vector in zip(request.imageUrls, vectors)
        ]
    finally:
        for image in images:
            image.close()
    return {"count": len(results), "results": results, **model_metadata()}
