from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import shutil
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image, ImageDraw, ImageFont


BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BASE_DIR / "outputs"
DEFAULT_IMAGE = BASE_DIR / "test" / "photo.JPG"
DEFAULT_WEIGHTS = BASE_DIR / "models" / "yoloe-26s-seg.pt"
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}

os.environ.setdefault("YOLO_CONFIG_DIR", str(BASE_DIR / ".ultralytics"))
os.environ.setdefault("MPLCONFIGDIR", str(BASE_DIR / ".matplotlib"))
os.environ.setdefault("TORCH_HOME", str(BASE_DIR / ".torch"))
os.environ.setdefault("HF_HOME", str(BASE_DIR / ".hf-cache"))
os.environ.setdefault("TRANSFORMERS_CACHE", str(BASE_DIR / ".hf-cache"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

from ultralytics import YOLOE


STRUCTURE_PROMPTS = {
    "podium": [
        "lectern with two microphones",
        "transparent acrylic podium with microphone",
        "conference speaking podium",
        "clear acrylic lectern on an outdoor stage",
    ],
    "stage_setup": [
        "conference stage set",
        "decorative event stage structure",
        "event stage scenery",
        "outdoor conference stage setup",
    ],
    "stage_platform": [
        "raised stage platform",
        "conference stage platform",
        "event stage deck",
        "outdoor raised event stage",
    ],
    "stage_stairs": [
        "stairs attached to a stage",
        "portable stage steps",
    ],
    "led_screen": [
        "LED video wall",
        "outdoor LED video wall",
        "large event LED display",
        "modular LED screen",
        "large black outdoor LED video wall",
    ],
    "backdrop": [
        "printed event stage backdrop",
        "branded conference backdrop wall",
        "step and repeat event backdrop",
    ],
    "registration_counter": [
        "event registration counter",
        "conference check-in desk",
    ],
    "gate": [
        "branded entrance arch",
        "event entrance gate",
    ],
    "exhibition_booth": [
        "trade show booth with branded counter",
        "exhibitor stand with products and counter",
    ],
}

GENERAL_PROMPTS = {
    "people": [
        "person",
    ],
    "chair": [
        "conference chair",
        "event audience chair",
    ],
    "side_table": [
        "small table beside a chair",
        "conference side table between chairs",
    ],
    "lighting": [
        "moving head stage light",
        "stage spotlight fixture",
    ],
    "speaker": [
        "PA loudspeaker cabinet",
        "stage PA speaker stack",
    ],
    "signage": [
        "freestanding event signboard",
        "freestanding directional sign",
        "event directional signboard",
        "conference wayfinding sign",
    ],
    "logo": [
        "printed company logo",
        "event sponsor logo",
    ],
    "giveaway": [
        "branded gift bag",
        "conference giveaway bag",
        "promotional merchandise item",
    ],
    "flag": [
        "national flag on flagpole",
        "event flag on pole",
    ],
}

GROUNDING_DINO_MODEL_ID = os.environ.get(
    "GROUNDING_DINO_MODEL_PATH", "IDEA-Research/grounding-dino-base"
)
PODIUM_FALLBACK_PROMPTS = [
    "conference lectern",
    "speaker podium",
    "white lectern with microphones",
    "transparent acrylic lectern",
]

OUTPUT_CATEGORIES = (
    tuple(STRUCTURE_PROMPTS)
    + tuple(GENERAL_PROMPTS)
    + ("review", "no_detections")
)

CATEGORY_MIN_CONF = {
    "people": 0.55,
    "podium": 0.28,
    "stage_setup": 0.30,
    "stage_platform": 0.25,
    "stage_stairs": 0.25,
    "led_screen": 0.30,
    "backdrop": 0.25,
    "registration_counter": 0.30,
    "gate": 0.30,
    "exhibition_booth": 0.40,
    "chair": 0.42,
    "side_table": 0.35,
    "lighting": 0.35,
    "speaker": 0.40,
    "signage": 0.30,
    "logo": 0.35,
    "giveaway": 0.40,
    "flag": 0.45,
}

COLORS = {
    "podium": "lime",
    "stage_platform": "orange",
    "stage_setup": "mediumblue",
    "stage_stairs": "yellow",
    "led_screen": "cyan",
    "backdrop": "dodgerblue",
    "lighting": "deeppink",
    "speaker": "turquoise",
    "people": "magenta",
    "chair": "red",
    "side_table": "white",
    "signage": "gold",
    "logo": "crimson",
    "giveaway": "violet",
    "registration_counter": "springgreen",
    "gate": "coral",
    "exhibition_booth": "blueviolet",
    "flag": "royalblue",
}

CATEGORY_RELIABILITY = {
    "podium": 1.05,
    "led_screen": 1.00,
    "signage": 1.00,
    "registration_counter": 0.98,
    "gate": 0.98,
    "stage_setup": 0.97,
    "backdrop": 0.95,
    "exhibition_booth": 0.95,
    "stage_stairs": 0.92,
    "stage_platform": 0.90,
    "speaker": 0.88,
    "lighting": 0.85,
    "chair": 0.82,
    "side_table": 0.78,
    "flag": 0.78,
    "giveaway": 0.65,
    "logo": 0.55,
    "people": 0.50,
}

PRIMARY_SORT_CATEGORIES = {
    "podium",
    "stage_setup",
    "stage_platform",
    "stage_stairs",
    "led_screen",
    "backdrop",
    "registration_counter",
    "gate",
    "exhibition_booth",
    "speaker",
    "lighting",
    "signage",
    "chair",
    "side_table",
}

CATEGORY_MAX_DETECTIONS = {
    "podium": 2,
    "stage_setup": 3,
    "stage_platform": 3,
    "stage_stairs": 3,
    "led_screen": 3,
    "backdrop": 3,
    "registration_counter": 4,
    "gate": 2,
    "exhibition_booth": 8,
    "signage": 10,
}

CATEGORY_GEOMETRY = {
    "podium": {
        "min_area": 0.008,
        "max_area": 0.30,
        "min_aspect": 0.20,
        "max_aspect": 1.80,
        "min_edge_margin": 0.002,
    },
    "stage_setup": {
        "min_area": 0.04,
        "max_area": 0.95,
        "min_aspect": 0.35,
        "max_aspect": 7.00,
    },
    "stage_platform": {
        "min_area": 0.01,
        "max_area": 0.75,
        "min_aspect": 0.80,
        "min_center_y": 0.48,
    },
    "stage_stairs": {
        "min_area": 0.003,
        "max_area": 0.35,
        "min_aspect": 0.70,
        "min_center_y": 0.45,
    },
    "led_screen": {
        "min_area": 0.04,
        "max_area": 0.90,
        "min_aspect": 0.50,
        "max_aspect": 6.00,
    },
    "backdrop": {
        "min_area": 0.02,
        "max_area": 0.90,
        "min_aspect": 0.40,
        "max_aspect": 6.00,
    },
    "registration_counter": {
        "min_area": 0.003,
        "max_area": 0.45,
        "min_aspect": 0.50,
        "max_aspect": 5.00,
        "min_center_y": 0.35,
    },
    "gate": {
        "min_area": 0.025,
        "max_area": 0.90,
        "min_aspect": 0.40,
        "max_aspect": 5.00,
    },
    "exhibition_booth": {
        "min_area": 0.025,
        "max_area": 0.90,
        "min_aspect": 0.45,
        "max_aspect": 6.00,
    },
    "chair": {
        "min_area": 0.0002,
        "max_area": 0.10,
        "min_aspect": 0.25,
        "max_aspect": 2.50,
    },
    "side_table": {
        "min_area": 0.0004,
        "max_area": 0.12,
        "min_aspect": 0.25,
        "max_aspect": 2.50,
    },
    "lighting": {
        "min_area": 0.0001,
        "max_area": 0.10,
    },
    "speaker": {
        "min_area": 0.0004,
        "max_area": 0.30,
        "min_aspect": 0.20,
        "max_aspect": 2.50,
    },
    "signage": {
        "min_area": 0.002,
        "max_area": 0.55,
        "min_aspect": 0.18,
        "max_aspect": 2.50,
    },
    "logo": {
        "min_area": 0.0001,
        "max_area": 0.08,
    },
    "giveaway": {
        "min_area": 0.0001,
        "max_area": 0.08,
    },
    "flag": {
        "min_area": 0.0003,
        "max_area": 0.20,
    },
}


def prepare_prompts(*categories: dict[str, list[str]]) -> tuple[list[str], dict[str, str]]:
    labels: list[str] = []
    normalization: dict[str, str] = {}

    for category_group in categories:
        for category, prompts in category_group.items():
            for prompt in prompts:
                labels.append(prompt)
                normalization[prompt.lower()] = category

    return labels, normalization


CLASS_LABELS, LABEL_NORMALIZATION = prepare_prompts(STRUCTURE_PROMPTS, GENERAL_PROMPTS)


def resolve_path(path_text: str | Path, default_parent: Path | None = None) -> Path:
    path = Path(path_text)
    if not path.is_absolute() and default_parent is not None:
        path = default_parent / path
    return path.resolve()


def find_images(input_path: Path) -> list[Path]:
    if input_path.is_file():
        return [input_path]

    images = [
        path
        for path in sorted(input_path.iterdir())
        if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS
    ]
    if not images:
        raise FileNotFoundError(f"No images found in folder: {input_path}")

    return images


def file_digest(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def deduplicate_images(
    image_paths: list[Path],
) -> tuple[list[Path], list[dict[str, str]]]:
    unique_images: list[Path] = []
    first_path_by_digest: dict[str, Path] = {}
    duplicates: list[dict[str, str]] = []

    for image_path in image_paths:
        digest = file_digest(image_path)
        original = first_path_by_digest.get(digest)
        if original is None:
            first_path_by_digest[digest] = image_path
            unique_images.append(image_path)
            continue

        duplicates.append(
            {
                "image": image_path.name,
                "duplicate_of": original.name,
                "sha256": digest,
            }
        )

    return unique_images, duplicates


def select_device(requested: str) -> str:
    if requested != "auto":
        return requested
    return "0" if torch.cuda.is_available() else "cpu"


def normalized_label(label: str) -> str:
    return LABEL_NORMALIZATION.get(label.lower().strip(), label)


def normalize_result_names(results: list[Any]) -> None:
    for result in results:
        result.names = {
            class_id: normalized_label(label)
            for class_id, label in result.names.items()
        }


def iou(a: dict[str, float], b: dict[str, float]) -> float:
    x1 = max(a["xmin"], b["xmin"])
    y1 = max(a["ymin"], b["ymin"])
    x2 = min(a["xmax"], b["xmax"])
    y2 = min(a["ymax"], b["ymax"])

    intersection = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    area_a = (a["xmax"] - a["xmin"]) * (a["ymax"] - a["ymin"])
    area_b = (b["xmax"] - b["xmin"]) * (b["ymax"] - b["ymin"])
    union = area_a + area_b - intersection

    return intersection / union if union > 0 else 0.0


def overlap_over_smaller(a: dict[str, float], b: dict[str, float]) -> float:
    x1 = max(a["xmin"], b["xmin"])
    y1 = max(a["ymin"], b["ymin"])
    x2 = min(a["xmax"], b["xmax"])
    y2 = min(a["ymax"], b["ymax"])

    intersection = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    area_a = (a["xmax"] - a["xmin"]) * (a["ymax"] - a["ymin"])
    area_b = (b["xmax"] - b["xmin"]) * (b["ymax"] - b["ymin"])
    smaller_area = min(area_a, area_b)
    return intersection / smaller_area if smaller_area > 0 else 0.0


def box_metrics(
    bbox: dict[str, float],
    image_width: int,
    image_height: int,
) -> dict[str, float]:
    width = max(0.0, bbox["xmax"] - bbox["xmin"])
    height = max(0.0, bbox["ymax"] - bbox["ymin"])
    image_area = max(1, image_width * image_height)

    return {
        "area_ratio": (width * height) / image_area,
        "aspect_ratio": width / height if height > 0 else 0.0,
        "center_y": ((bbox["ymin"] + bbox["ymax"]) / 2) / max(1, image_height),
        "edge_margin": min(
            bbox["xmin"] / max(1, image_width),
            bbox["ymin"] / max(1, image_height),
            (image_width - bbox["xmax"]) / max(1, image_width),
            (image_height - bbox["ymax"]) / max(1, image_height),
        ),
    }


def passes_geometry(
    category: str,
    metrics: dict[str, float],
) -> bool:
    rules = CATEGORY_GEOMETRY.get(category, {})
    checks = (
        metrics["area_ratio"] >= rules.get("min_area", 0.0),
        metrics["area_ratio"] <= rules.get("max_area", 1.0),
        metrics["aspect_ratio"] >= rules.get("min_aspect", 0.0),
        metrics["aspect_ratio"] <= rules.get("max_aspect", float("inf")),
        metrics["center_y"] >= rules.get("min_center_y", 0.0),
        metrics["center_y"] <= rules.get("max_center_y", 1.0),
        metrics["edge_margin"] >= rules.get("min_edge_margin", 0.0),
    )
    return all(checks)


def remove_duplicates(
    detections: list[dict[str, Any]],
    iou_threshold: float = 0.50,
    cross_category_iou_threshold: float = 0.85,
) -> list[dict[str, Any]]:
    detections = sorted(
        detections,
        key=lambda detection: (
            detection["score"]
            * CATEGORY_RELIABILITY.get(detection["category"], 0.75)
        ),
        reverse=True,
    )
    kept: list[dict[str, Any]] = []
    category_counts: dict[str, int] = {}

    for detection in detections:
        category = detection["category"]
        if category_counts.get(category, 0) >= CATEGORY_MAX_DETECTIONS.get(
            category, 1000
        ):
            continue

        is_duplicate = any(
            (
                existing["category"] == category
                and iou(existing["bbox"], detection["bbox"]) >= iou_threshold
            )
            or (
                existing["category"] != category
                and iou(existing["bbox"], detection["bbox"])
                >= cross_category_iou_threshold
            )
            for existing in kept
        )
        if not is_duplicate:
            kept.append(detection)
            category_counts[category] = category_counts.get(category, 0) + 1

    return sorted(kept, key=lambda detection: detection["score"], reverse=True)


def resolve_semantic_conflicts(
    detections: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    side_tables = [
        detection
        for detection in detections
        if detection["category"] == "side_table"
    ]
    resolved: list[dict[str, Any]] = []

    for detection in detections:
        if detection["category"] != "podium":
            resolved.append(detection)
            continue

        stronger_side_table = any(
            float(side_table["score"]) >= float(detection["score"]) + 0.04
            and overlap_over_smaller(side_table["bbox"], detection["bbox"]) >= 0.65
            for side_table in side_tables
        )
        if not stronger_side_table:
            resolved.append(detection)

    return resolved


def refine_visual_categories(
    image_path: Path,
    detections: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    if not any(
        detection["category"] == "backdrop"
        for detection in detections
    ):
        return detections

    with Image.open(image_path) as source_image:
        image = source_image.convert("RGB")

    refined: list[dict[str, Any]] = []
    for detection in detections:
        if detection["category"] != "backdrop":
            refined.append(detection)
            continue

        box = detection["bbox"]
        width = max(0.0, box["xmax"] - box["xmin"])
        height = max(1.0, box["ymax"] - box["ymin"])
        crop = np.asarray(
            image.crop(
                (
                    int(box["xmin"]),
                    int(box["ymin"]),
                    int(box["xmax"]),
                    int(box["ymax"]),
                )
            ).convert("RGB")
        )
        mean_brightness = float(crop.mean()) if crop.size else 255.0
        if width / height >= 1.80 and mean_brightness <= 100.0:
            detection = dict(detection)
            detection["category"] = "led_screen"
            detection["source"] = "dark_wide_screen_validation"
            detection["mean_brightness"] = round(mean_brightness, 2)

        refined.append(detection)

    return remove_duplicates(refined)


def detections_to_json(
    results: list[Any],
    include_people: bool,
    offset_x: int = 0,
    offset_y: int = 0,
    full_image_size: tuple[int, int] | None = None,
) -> list[dict[str, Any]]:
    detections: list[dict[str, Any]] = []

    for result in results:
        names = result.names
        boxes = result.boxes
        if boxes is None:
            continue
        result_height, result_width = result.orig_shape
        if full_image_size is None:
            image_width, image_height = result_width, result_height
        else:
            image_width, image_height = full_image_size

        for box in boxes:
            class_id = int(box.cls[0].item())
            model_label = CLASS_LABELS[class_id] if class_id < len(CLASS_LABELS) else str(class_id)
            category = names.get(class_id, normalized_label(model_label))
            if category == "people" and not include_people:
                continue

            score = float(box.conf[0].item())
            if score < CATEGORY_MIN_CONF.get(category, 0.20):
                continue

            xyxy = [float(value) for value in box.xyxy[0].tolist()]
            bbox = {
                "xmin": round(xyxy[0] + offset_x, 2),
                "ymin": round(xyxy[1] + offset_y, 2),
                "xmax": round(xyxy[2] + offset_x, 2),
                "ymax": round(xyxy[3] + offset_y, 2),
            }
            metrics = box_metrics(bbox, image_width=image_width, image_height=image_height)
            if not passes_geometry(category, metrics):
                continue

            detections.append(
                {
                    "category": category,
                    "model_label": model_label,
                    "score": round(score, 4),
                    "area_ratio": round(metrics["area_ratio"], 5),
                    "bbox": bbox,
                }
            )

    return remove_duplicates(detections)


def tile_windows(
    image_width: int,
    image_height: int,
    grid_size: int,
    overlap: float,
) -> list[tuple[int, int, int, int]]:
    if grid_size <= 1:
        return []

    step_x = math.ceil(image_width / grid_size)
    step_y = math.ceil(image_height / grid_size)
    pad_x = round(step_x * overlap)
    pad_y = round(step_y * overlap)
    windows: list[tuple[int, int, int, int]] = []

    for row in range(grid_size):
        for column in range(grid_size):
            xmin = max(0, column * step_x - pad_x)
            ymin = max(0, row * step_y - pad_y)
            xmax = min(image_width, (column + 1) * step_x + pad_x)
            ymax = min(image_height, (row + 1) * step_y + pad_y)
            windows.append((xmin, ymin, xmax, ymax))

    return windows


def predict_detections(
    model: YOLOE,
    image_path: Path,
    conf: float,
    imgsz: int,
    device: str,
    include_people: bool,
    tile_grid: int,
    tile_overlap: float,
) -> list[dict[str, Any]]:
    results = model.predict(
        source=str(image_path),
        conf=conf,
        imgsz=imgsz,
        device=device,
        verbose=False,
    )
    normalize_result_names(results)
    detections = detections_to_json(results, include_people=include_people)

    if tile_grid <= 1:
        return resolve_semantic_conflicts(detections)

    with Image.open(image_path) as source_image:
        source_image = source_image.convert("RGB")
        image_width, image_height = source_image.size

        for xmin, ymin, xmax, ymax in tile_windows(
            image_width=image_width,
            image_height=image_height,
            grid_size=tile_grid,
            overlap=tile_overlap,
        ):
            tile = source_image.crop((xmin, ymin, xmax, ymax))
            tile_results = model.predict(
                source=tile,
                conf=conf,
                imgsz=imgsz,
                device=device,
                verbose=False,
            )
            normalize_result_names(tile_results)
            detections.extend(
                detections_to_json(
                    tile_results,
                    include_people=include_people,
                    offset_x=xmin,
                    offset_y=ymin,
                    full_image_size=(image_width, image_height),
                )
            )

    return resolve_semantic_conflicts(remove_duplicates(detections))


def load_podium_fallback_detector(device: str) -> Any:
    from transformers import pipeline

    pipeline_device = -1 if device == "cpu" else int(device)
    return pipeline(
        task="zero-shot-object-detection",
        model=GROUNDING_DINO_MODEL_ID,
        device=pipeline_device,
        local_files_only=True,
    )


def podium_visual_metrics(
    image: Image.Image,
    bbox: dict[str, float],
) -> dict[str, float]:
    crop = np.asarray(
        image.crop(
            (
                int(bbox["xmin"]),
                int(bbox["ymin"]),
                int(bbox["xmax"]),
                int(bbox["ymax"]),
            )
        ).convert("RGB")
    )
    if crop.size == 0:
        return {}

    gray = cv2.cvtColor(crop, cv2.COLOR_RGB2GRAY)
    scale = 400 / max(gray.shape)
    resized = cv2.resize(gray, None, fx=scale, fy=scale)
    height, width = resized.shape
    edges = cv2.Canny(resized, 60, 160)
    lines = cv2.HoughLinesP(
        edges,
        1,
        np.pi / 180,
        threshold=35,
        minLineLength=max(20, int(min(width, height) * 0.15)),
        maxLineGap=12,
    )

    longest_vertical = 0.0
    if lines is not None:
        for x1, y1, x2, y2 in lines.reshape(-1, 4):
            dx = abs(int(x2) - int(x1))
            dy = abs(int(y2) - int(y1))
            if dy > dx * 3:
                longest_vertical = max(longest_vertical, dy / height)

    band_means: list[float] = []
    band_spans: list[float] = []
    for start in (0.0, 0.25, 0.50, 0.75):
        gray_band = gray[
            int(gray.shape[0] * start) : int(gray.shape[0] * (start + 0.25))
        ]
        band_means.append(float(gray_band.mean()))
        edge_band = edges[
            int(edges.shape[0] * start) : int(edges.shape[0] * (start + 0.25))
        ]
        spans = []
        for row in edge_band:
            points = np.flatnonzero(row)
            if len(points) >= 4:
                spans.append((points[-1] - points[0]) / max(1, edge_band.shape[1]))
        band_spans.append(float(np.median(spans)) if spans else 0.0)

    return {
        "edge_density": float((edges > 0).mean()),
        "vertical_line": longest_vertical,
        "bottom_mean": band_means[3],
        "top_span": band_spans[0],
        "middle_span": (band_spans[1] + band_spans[2]) / 2,
        "bottom_span": band_spans[3],
    }


def passes_podium_visual_check(metrics: dict[str, float]) -> bool:
    if not metrics:
        return False

    spans = (
        metrics["top_span"],
        metrics["middle_span"],
        metrics["bottom_span"],
    )
    looks_like_flat_board = min(spans) > 0.85 and max(spans) - min(spans) < 0.05
    looks_like_full_width_sign = (
        metrics["middle_span"] > 0.94 and metrics["bottom_span"] > 0.89
    )

    return all(
        (
            metrics["edge_density"] <= 0.20,
            metrics["vertical_line"] <= 0.90,
            metrics["bottom_mean"] >= 45.0,
            metrics["bottom_span"] >= 0.70,
            not looks_like_flat_board,
            not looks_like_full_width_sign,
        )
    )


def passes_small_white_podium_check(metrics: dict[str, float]) -> bool:
    if not metrics:
        return False

    return all(
        (
            metrics["edge_density"] <= 0.14,
            metrics["vertical_line"] <= 0.90,
            metrics["bottom_mean"] >= 45.0,
            0.25 <= metrics["middle_span"] <= 0.90,
            metrics["bottom_span"] >= 0.50,
        )
    )


def detect_podium_fallback(
    detector: Any,
    image_path: Path,
) -> list[dict[str, Any]]:
    with Image.open(image_path) as source_image:
        image = source_image.convert("RGB")
        predictions = detector(
            image,
            candidate_labels=PODIUM_FALLBACK_PROMPTS,
            threshold=0.10,
        )

    return podium_detections_from_predictions(image, predictions)


def podium_detections_from_predictions(
    image: Image.Image,
    predictions: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    image_width, image_height = image.size
    candidates: list[dict[str, Any]] = []
    for prediction in predictions:
        box = prediction["box"]
        bbox = {
            "xmin": round(max(0.0, float(box["xmin"])), 2),
            "ymin": round(max(0.0, float(box["ymin"])), 2),
            "xmax": round(min(float(image_width), float(box["xmax"])), 2),
            "ymax": round(min(float(image_height), float(box["ymax"])), 2),
        }
        metrics = box_metrics(
            bbox,
            image_width=image_width,
            image_height=image_height,
        )
        area_ratio = metrics["area_ratio"]
        aspect_ratio = metrics["aspect_ratio"]
        center_y = metrics["center_y"]

        if not (
            0.025 <= area_ratio <= 0.22
            and 0.30 <= aspect_ratio <= 1.30
            and center_y >= 0.35
            and metrics["edge_margin"] >= 0.002
        ):
            continue

        raw_score = float(prediction["score"])
        visual_metrics = podium_visual_metrics(image, bbox)
        small_white_podium = (
            str(prediction["label"]) == "white lectern with microphones"
            and 0.025 <= area_ratio <= 0.05
            and raw_score >= 0.15
            and passes_small_white_podium_check(visual_metrics)
        )
        if not (
            passes_podium_visual_check(visual_metrics)
            or small_white_podium
        ):
            continue

        evidence_score = raw_score + 0.30 * math.sqrt(area_ratio)
        minimum_evidence = 0.20 if small_white_podium else 0.27
        if evidence_score < minimum_evidence:
            continue

        candidates.append(
            {
                "category": "podium",
                "model_label": str(prediction["label"]),
                "score": round(min(evidence_score, 0.99), 4),
                "raw_score": round(raw_score, 4),
                "area_ratio": round(area_ratio, 5),
                "source": "grounding_dino_podium",
                "small_object_fallback": small_white_podium,
                "visual_validation": {
                    key: round(value, 4)
                    for key, value in visual_metrics.items()
                },
                "bbox": bbox,
            }
        )

    if not candidates:
        return []

    best = max(candidates, key=lambda detection: float(detection["score"]))
    return [best]


def detect_small_podium_in_stage_region(
    detector: Any,
    image_path: Path,
    stage_detections: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    region_candidates = [
        detection
        for detection in stage_detections
        if detection["category"]
        in {"backdrop", "led_screen", "stage_platform", "stage_setup"}
    ]
    if not region_candidates:
        return []

    region_detection = max(
        region_candidates,
        key=lambda detection: float(detection.get("area_ratio", 0.0)),
    )

    with Image.open(image_path) as source_image:
        image = source_image.convert("RGB")
    image_width, image_height = image.size
    region_box = region_detection["bbox"]
    region_width = region_box["xmax"] - region_box["xmin"]
    region_height = region_box["ymax"] - region_box["ymin"]
    region = (
        max(0, int(region_box["xmin"] - region_width * 0.20)),
        max(0, int(region_box["ymin"] - region_height * 0.30)),
        min(image_width, int(region_box["xmax"] + region_width * 0.20)),
        min(image_height, int(region_box["ymax"] + region_height * 0.35)),
    )
    crop = image.crop(region)
    predictions = detector(
        crop,
        candidate_labels=PODIUM_FALLBACK_PROMPTS,
        threshold=0.05,
    )

    candidates: list[dict[str, Any]] = []
    for prediction in predictions:
        if str(prediction["label"]) not in {
            "white lectern with microphones",
            "transparent acrylic lectern",
        }:
            continue

        box = prediction["box"]
        local_bbox = {
            "xmin": max(0.0, float(box["xmin"])),
            "ymin": max(0.0, float(box["ymin"])),
            "xmax": min(float(crop.width), float(box["xmax"])),
            "ymax": min(float(crop.height), float(box["ymax"])),
        }
        geometry = box_metrics(local_bbox, crop.width, crop.height)
        visual = podium_visual_metrics(crop, local_bbox)
        raw_score = float(prediction["score"])

        if not (
            raw_score >= 0.085
            and 0.005 <= geometry["area_ratio"] <= 0.05
            and 0.35 <= geometry["aspect_ratio"] <= 1.25
            and 0.30 <= geometry["center_y"] <= 0.90
            and geometry["edge_margin"] >= 0.01
            and visual
            and 0.01 <= visual["edge_density"] <= 0.14
            and visual["vertical_line"] <= 0.90
            and visual["bottom_mean"] >= 45.0
            and 0.20 <= visual["top_span"] <= 0.92
            and 0.20 <= visual["middle_span"] <= 0.90
            and 0.18 <= visual["bottom_span"] <= 0.96
        ):
            continue

        evidence_score = raw_score + 0.10 * math.sqrt(geometry["area_ratio"])
        bbox = {
            "xmin": round(local_bbox["xmin"] + region[0], 2),
            "ymin": round(local_bbox["ymin"] + region[1], 2),
            "xmax": round(local_bbox["xmax"] + region[0], 2),
            "ymax": round(local_bbox["ymax"] + region[1], 2),
        }
        full_metrics = box_metrics(bbox, image_width, image_height)
        candidates.append(
            {
                "category": "podium",
                "model_label": str(prediction["label"]),
                "score": round(min(evidence_score, 0.99), 4),
                "raw_score": round(raw_score, 4),
                "area_ratio": round(full_metrics["area_ratio"], 5),
                "source": "grounding_dino_podium",
                "small_object_fallback": True,
                "stage_region_fallback": True,
                "visual_validation": {
                    key: round(value, 4)
                    for key, value in visual.items()
                },
                "bbox": bbox,
            }
        )

    if not candidates:
        return []

    return [
        max(candidates, key=lambda detection: float(detection["score"]))
    ]


def draw_detections(
    image_path: Path,
    detections: list[dict[str, Any]],
    output_path: Path,
    sorted_category: str,
) -> None:
    image = Image.open(image_path).convert("RGB")
    draw = ImageDraw.Draw(image)
    font_size = max(18, round(min(image.size) / 90))
    line_width = max(3, round(min(image.size) / 500))
    windows_font = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / "arialbd.ttf"
    try:
        font = ImageFont.truetype(str(windows_font), font_size)
    except OSError:
        font = ImageFont.load_default()

    header = f"IMAGE CATEGORY: {sorted_category}"
    header_box = draw.textbbox((0, 0), header, font=font)
    header_width = header_box[2] - header_box[0]
    header_height = header_box[3] - header_box[1]
    header_padding = max(8, font_size // 3)
    draw.rectangle(
        (
            0,
            0,
            header_width + header_padding * 2,
            header_height + header_padding * 2,
        ),
        fill="black",
    )
    draw.text(
        (header_padding, header_padding),
        header,
        fill="white",
        font=font,
    )

    for detection in detections:
        box = detection["bbox"]
        category = detection["category"]
        score = detection["score"]
        color = COLORS.get(category, "red")
        coordinates = (
            int(box["xmin"]),
            int(box["ymin"]),
            int(box["xmax"]),
            int(box["ymax"]),
        )
        label = f"{category} {score:.2f}"
        text_box = draw.textbbox((coordinates[0], coordinates[1]), label, font=font)
        text_width = text_box[2] - text_box[0]
        text_height = text_box[3] - text_box[1]
        label_padding = max(4, font_size // 5)
        label_y = max(0, coordinates[1] - text_height - label_padding * 2)

        draw.rectangle(coordinates, outline=color, width=line_width)
        draw.rectangle(
            (
                coordinates[0],
                label_y,
                coordinates[0] + text_width + label_padding * 2,
                label_y + text_height + label_padding * 2,
            ),
            fill=color,
        )
        draw.text(
            (coordinates[0] + label_padding, label_y + label_padding),
            label,
            fill="black",
            font=font,
        )

    image.save(output_path, quality=95)


def output_paths_for_image(
    image_path: Path,
    output_arg: str,
    json_arg: str,
    multiple_images: bool,
) -> tuple[Path, Path]:
    output_path = resolve_path(output_arg)
    json_path = resolve_path(json_arg)

    if multiple_images:
        root_dir = output_path if output_path.suffix == "" else output_path.parent
        json_root_dir = json_path if json_path.suffix == "" else json_path.parent
        output_dir = root_dir / "images"
        json_dir = json_root_dir / "json"
        return (
            (output_dir / f"{image_path.stem}_detected.jpg").resolve(),
            (json_dir / f"{image_path.stem}_detections.json").resolve(),
        )

    return output_path, json_path


def summary_path_for_folder(output_arg: str) -> Path:
    output_path = resolve_path(output_arg)
    output_dir = output_path if output_path.suffix == "" else output_path.parent
    return (output_dir / "summary.json").resolve()


def category_root_for_folder(output_arg: str) -> Path:
    output_path = resolve_path(output_arg)
    output_dir = output_path if output_path.suffix == "" else output_path.parent
    return (output_dir / "categories").resolve()


def ensure_category_folders(category_root: Path) -> None:
    for category in OUTPUT_CATEGORIES:
        (category_root / category).mkdir(parents=True, exist_ok=True)


def clean_previous_generated_files(
    image_paths: list[Path],
    output_arg: str,
    json_arg: str,
) -> None:
    generated_names: set[str] = set()

    for image_path in image_paths:
        output_path, json_path = output_paths_for_image(
            image_path=image_path,
            output_arg=output_arg,
            json_arg=json_arg,
            multiple_images=True,
        )
        for generated_path in (output_path, json_path):
            if generated_path.is_file():
                generated_path.unlink()
        generated_names.add(output_path.name)

    category_root = category_root_for_folder(output_arg)
    if not category_root.is_dir():
        return

    for category_dir in category_root.iterdir():
        if not category_dir.is_dir():
            continue
        for generated_name in generated_names:
            category_copy = category_dir / generated_name
            if category_copy.is_file():
                category_copy.unlink()


def category_evidence(detections: list[dict[str, Any]]) -> dict[str, float]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for detection in detections:
        grouped.setdefault(detection["category"], []).append(detection)

    scores: dict[str, float] = {}
    for category, category_detections in grouped.items():
        best_confidence = max(float(item["score"]) for item in category_detections)
        largest_area = max(float(item.get("area_ratio", 0.0)) for item in category_detections)
        support_bonus = 0.025 * min(max(len(category_detections) - 1, 0), 2)
        reliability = CATEGORY_RELIABILITY.get(category, 0.75)
        evidence = (
            best_confidence * reliability
            + 0.45 * math.sqrt(largest_area)
            + support_bonus
        )
        if category == "podium" and any(
            item.get("source") == "grounding_dino_podium"
            for item in category_detections
        ):
            evidence += 0.30
        scores[category] = round(evidence, 4)

    return scores


def best_category(
    detections: list[dict[str, Any]],
) -> tuple[str, dict[str, float], str]:
    if not detections:
        return "no_detections", {}, "no accepted detections"

    scores = category_evidence(detections)
    if any(
        detection.get("source") == "grounding_dino_podium"
        for detection in detections
    ):
        return "podium", scores, "validated by podium fallback detector"

    primary_scores = {
        category: score
        for category, score in scores.items()
        if category in PRIMARY_SORT_CATEGORIES
    }
    sortable_scores = primary_scores or scores
    ranked = sorted(sortable_scores.items(), key=lambda item: item[1], reverse=True)
    top_category, top_score = ranked[0]

    if top_score < 0.60:
        return "review", scores, f"weak evidence ({top_score:.2f})"

    if len(ranked) > 1:
        second_category, second_score = ranked[1]
        if top_score - second_score < 0.06:
            return (
                "review",
                scores,
                (
                    f"ambiguous: {top_category} {top_score:.2f} vs "
                    f"{second_category} {second_score:.2f}"
                ),
            )

    return top_category, scores, f"selected with evidence {top_score:.2f}"


def copy_to_category_folder(
    annotated_image_path: Path,
    category: str,
    category_root: Path,
) -> None:
    category_dir = category_root / category
    category_dir.mkdir(parents=True, exist_ok=True)
    shutil.copy2(
        annotated_image_path,
        category_dir / annotated_image_path.name,
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run YOLOE detection on GPU when available.")
    parser.add_argument(
        "image",
        nargs="?",
        default=str(DEFAULT_IMAGE),
        help="Input image or folder path. Defaults to test/photo.JPG.",
    )
    parser.add_argument(
        "--weights",
        default=str(DEFAULT_WEIGHTS),
        help="YOLOE weights path.",
    )
    parser.add_argument(
        "--output",
        default=str(OUTPUT_DIR / "yolo_detected.jpg"),
        help="Annotated output image path.",
    )
    parser.add_argument(
        "--json",
        default=str(OUTPUT_DIR / "yolo_detections.json"),
        help="Detection JSON output path.",
    )
    parser.add_argument(
        "--device",
        default="auto",
        help="Use auto, cpu, or a CUDA device id like 0.",
    )
    parser.add_argument(
        "--conf",
        type=float,
        default=0.15,
        help="Global model threshold before stricter per-category filtering.",
    )
    parser.add_argument(
        "--include-people",
        action="store_true",
        help="Include person detections. Disabled by default for event setup checking.",
    )
    parser.add_argument(
        "--imgsz",
        type=int,
        default=1280,
        help="Inference image size.",
    )
    parser.add_argument(
        "--tiles",
        type=int,
        default=1,
        help="Tile grid size. Use 2 for slower, higher-accuracy small-object detection.",
    )
    parser.add_argument(
        "--tile-overlap",
        type=float,
        default=0.15,
        help="Overlap between neighboring tiles, from 0.0 to 0.5.",
    )
    parser.add_argument(
        "--podium-fallback",
        action=argparse.BooleanOptionalAction,
        default=True,
        help="Use cached Grounding DINO on GPU to validate and improve podium boxes.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()

    input_path = resolve_path(args.image)
    weights_path = resolve_path(args.weights)

    if not input_path.exists():
        raise FileNotFoundError(f"Input image or folder does not exist: {input_path}")
    if not weights_path.exists():
        raise FileNotFoundError(f"Model weights do not exist: {weights_path}")
    if args.tiles < 1:
        raise ValueError("--tiles must be at least 1")
    if not 0.0 <= args.tile_overlap <= 0.5:
        raise ValueError("--tile-overlap must be between 0.0 and 0.5")

    all_image_paths = find_images(input_path)
    image_paths, skipped_duplicates = deduplicate_images(all_image_paths)
    folder_input = input_path.is_dir()

    if folder_input:
        clean_previous_generated_files(
            image_paths=all_image_paths,
            output_arg=args.output,
            json_arg=args.json,
        )
        ensure_category_folders(category_root_for_folder(args.output))

    (BASE_DIR / "runs").mkdir(parents=True, exist_ok=True)

    device = select_device(args.device)
    if device != "cpu":
        print(f"Using CUDA GPU {device}: {torch.cuda.get_device_name(int(device))}")
    else:
        print("Using CPU")

    model = YOLOE(str(weights_path))
    model.set_classes(CLASS_LABELS, model.get_text_pe(CLASS_LABELS))

    print(f"Testing {len(image_paths)} unique image(s)")
    if skipped_duplicates:
        print(f"Skipping {len(skipped_duplicates)} exact duplicate image(s)")
    summaries: list[dict[str, Any]] = []
    detections_by_path: dict[Path, list[dict[str, Any]]] = {}
    for image_path in image_paths:
        detections = predict_detections(
            model=model,
            image_path=image_path,
            conf=args.conf,
            imgsz=args.imgsz,
            device=device,
            include_people=args.include_people,
            tile_grid=args.tiles,
            tile_overlap=args.tile_overlap,
        )
        detections_by_path[image_path] = refine_visual_categories(
            image_path,
            detections,
        )

    podium_detections_by_path: dict[Path, list[dict[str, Any]]] = {}
    if args.podium_fallback:
        podium_image_paths = [
            image_path
            for image_path, detections in detections_by_path.items()
            if len(image_paths) == 1
            or any(
                detection["category"]
                in {
                    "podium",
                    "stage_setup",
                    "stage_platform",
                    "backdrop",
                    "led_screen",
                }
                for detection in detections
            )
        ]
        print(
            "Loading Grounding DINO podium fallback for "
            f"{len(podium_image_paths)} stage image(s)..."
        )
        podium_detector = load_podium_fallback_detector(device)
        for image_path in podium_image_paths:
            fallback_detections = detect_podium_fallback(
                detector=podium_detector,
                image_path=image_path,
            )
            needs_stage_region_search = len(image_paths) == 1 or any(
                detection.get("source") == "dark_wide_screen_validation"
                for detection in detections_by_path[image_path]
            )
            if (
                not fallback_detections
                and args.tiles >= 2
                and needs_stage_region_search
            ):
                fallback_detections = detect_small_podium_in_stage_region(
                    detector=podium_detector,
                    image_path=image_path,
                    stage_detections=detections_by_path[image_path],
                )
            podium_detections_by_path[image_path] = fallback_detections

    for image_path in image_paths:
        output_path, json_path = output_paths_for_image(
            image_path=image_path,
            output_arg=args.output,
            json_arg=args.json,
            multiple_images=folder_input,
        )
        output_path.parent.mkdir(parents=True, exist_ok=True)
        json_path.parent.mkdir(parents=True, exist_ok=True)

        detections = list(detections_by_path[image_path])
        if args.podium_fallback:
            fallback_detections = podium_detections_by_path.get(image_path, [])
            if fallback_detections:
                detections = [
                    detection
                    for detection in detections
                    if detection["category"] != "podium"
                ]
                detections.extend(fallback_detections)
                detections.sort(
                    key=lambda detection: float(detection["score"]),
                    reverse=True,
                )

        sorted_category, category_scores, category_reason = best_category(detections)
        draw_detections(
            image_path,
            detections,
            output_path,
            sorted_category=sorted_category,
        )

        if folder_input:
            copy_to_category_folder(
                annotated_image_path=output_path,
                category=sorted_category,
                category_root=category_root_for_folder(args.output),
            )

        output = {
            "image": str(image_path),
            "weights": str(weights_path),
            "device": device,
            "sorted_category": sorted_category,
            "category_reason": category_reason,
            "category_scores": category_scores,
            "detections": detections,
        }

        with open(json_path, "w", encoding="utf-8") as file:
            json.dump(output, file, indent=2)

        detected_categories = sorted({detection["category"] for detection in detections})

        summaries.append(
            {
                "image": image_path.name,
                "detections": len(detections),
                "sorted_category": sorted_category,
                "category_reason": category_reason,
                "category_scores": category_scores,
                "detected_categories": detected_categories,
                "output_image": str(output_path),
                "output_json": str(json_path),
            }
        )

        print(f"\n{image_path.name}: {len(detections)} detections")
        print(f"Sorted category: {sorted_category} ({category_reason})")
        print(f"Saved image: {output_path}")
        print(f"Saved JSON: {json_path}")

    if folder_input:
        summary_path = summary_path_for_folder(args.output)
        summary_path.parent.mkdir(parents=True, exist_ok=True)
        with open(summary_path, "w", encoding="utf-8") as file:
            json.dump(
                {
                    "input_folder": str(input_path),
                    "processed_unique_images": len(image_paths),
                    "skipped_duplicate_images": len(skipped_duplicates),
                    "duplicates": skipped_duplicates,
                    "images": summaries,
                },
                file,
                indent=2,
            )
        print(f"\nSaved summary: {summary_path}")


if __name__ == "__main__":
    main()
