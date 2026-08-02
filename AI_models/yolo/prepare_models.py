"""Fetch pinned inference artifacts and verify their identities."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import tempfile
import urllib.request
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_MANIFEST = BASE_DIR / "model-artifacts.json"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download_verified(url: str, expected_sha256: str, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.is_file() and sha256(destination) == expected_sha256:
        print(f"Verified cached model artifact: {destination}")
        return

    request = urllib.request.Request(url, headers={"User-Agent": "paradigm-model-packager/1"})
    token = os.environ.get("MODEL_ARTIFACT_TOKEN")
    if token:
        request.add_header("Authorization", f"Bearer {token}")

    temporary_path: Path | None = None
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as temporary:
                temporary_path = Path(temporary.name)
                shutil.copyfileobj(response, temporary)
        actual_sha256 = sha256(temporary_path)
        if actual_sha256 != expected_sha256:
            raise RuntimeError(
                f"Model checksum mismatch for {url}: expected {expected_sha256}, got {actual_sha256}"
            )
        temporary_path.replace(destination)
        print(f"Installed verified model artifact: {destination}")
    finally:
        if temporary_path and temporary_path.exists():
            temporary_path.unlink()


def prepare(manifest_path: Path, model_dir: Path) -> None:
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    artifacts = manifest["artifacts"]
    yolo = artifacts["yolo"]
    # An approved internal registry can mirror the pinned public asset. The
    # reviewed digest remains the artifact's identity.
    yolo_url = os.environ.get("YOLO_MODEL_ARTIFACT_URL") or yolo["source"]
    download_verified(yolo_url, yolo["sha256"], model_dir / yolo["name"])

    fallback = artifacts["podiumFallback"]
    fallback_dir = model_dir / "grounding-dino-base"
    marker = fallback_dir / ".artifact-revision"
    if marker.is_file() and marker.read_text(encoding="utf-8").strip() == fallback["revision"]:
        print(f"Verified cached Hugging Face snapshot: {fallback_dir}")
        return

    from huggingface_hub import snapshot_download

    snapshot_download(
        repo_id=fallback["repository"],
        revision=fallback["revision"],
        local_dir=fallback_dir,
        token=os.environ.get("HF_TOKEN"),
    )
    marker.write_text(f'{fallback["revision"]}\n', encoding="utf-8")
    print(f"Installed pinned Hugging Face snapshot: {fallback_dir}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Package verified YOLO inference artifacts.")
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST)
    parser.add_argument("--model-dir", type=Path, default=BASE_DIR / "models")
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    prepare(args.manifest.resolve(), args.model_dir.resolve())
