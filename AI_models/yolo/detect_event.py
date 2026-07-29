from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from typing import Any

BASE_DIR = Path(__file__).resolve().parent
OUTPUT_DIR = BASE_DIR / "outputs"
os.environ.setdefault("HF_HOME", str(BASE_DIR / ".hf-cache"))
os.environ.setdefault("TRANSFORMERS_CACHE", str(BASE_DIR / ".hf-cache"))
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import torch
from PIL import Image, ImageDraw
from transformers import pipeline


MODEL_ID = "IDEA-Research/grounding-dino-base"


# ---------------------------------------------------------
# EVENT-SPECIFIC OBJECT PROMPTS
# ---------------------------------------------------------

STRUCTURE_PROMPTS = {
    "podium": [
        "transparent acrylic lectern",
        "conference lectern",
        "speaker lectern",
        "event podium",
    ],

    "stage_platform": [
        "raised event stage platform",
        "conference stage platform",
        "stage deck",
        "raised platform for speakers",
    ],

    "stage_stairs": [
        "stage stairs",
        "stage steps",
        "stairs leading to a stage",
    ],

    "led_screen": [
        "large LED video wall",
        "event LED screen",
        "large stage display screen",
    ],

    "backdrop": [
        "event stage backdrop",
        "branded backdrop",
        "conference backdrop",
    ],

    "registration_counter": [
        "event registration desk",
        "registration counter",
        "conference check-in desk",
        "welcome desk",
    ],

    "gate": [
        "event entrance gate",
        "branded entrance arch",
        "event entrance structure",
    ],

    "exhibition_booth": [
        "exhibition booth",
        "trade show booth",
        "event exhibition stand",
    ],
}


GENERAL_PROMPTS = {
    "people": [
        "person",
        "event attendee",
        "speaker",
    ],

    "chair": [
        "chair",
        "event chair",
        "conference chair",
    ],

    "side_table": [
        "side table",
        "small event table",
    ],

    "lighting": [
        "stage spotlight",
        "stage lighting fixture",
        "moving head stage light",
        "event lighting equipment",
    ],

    "speaker": [
        "PA speaker",
        "loudspeaker",
        "stage speaker cabinet",
    ],

    "signage": [
        "event signage",
        "directional sign",
        "branded event sign",
    ],

    "logo": [
        "company logo",
        "brand logo",
        "event logo",
    ],

    "giveaway": [
        "promotional gift",
        "gift bag",
        "branded giveaway item",
    ],
}


def prepare_prompts(
    categories: dict[str, list[str]]
) -> tuple[list[str], dict[str, str]]:
    """
    Returns:
        candidate_labels:
            Labels sent to Grounding DINO.

        normalization:
            Converts model label -> company category.
    """

    candidate_labels: list[str] = []
    normalization: dict[str, str] = {}

    for category, prompts in categories.items():
        for prompt in prompts:
            candidate_labels.append(prompt)
            normalization[prompt.lower()] = category

    return candidate_labels, normalization


STRUCTURE_LABELS, STRUCTURE_NORMALIZATION = prepare_prompts(
    STRUCTURE_PROMPTS
)

GENERAL_LABELS, GENERAL_NORMALIZATION = prepare_prompts(
    GENERAL_PROMPTS
)


def resolve_image_path(image_path: str) -> Path:
    path = Path(image_path)

    candidates = [path]
    if not path.is_absolute():
        candidates.extend([
            BASE_DIR / path,
            BASE_DIR / "test" / path,
        ])

    for candidate in candidates:
        if candidate.exists():
            return candidate.resolve()

    checked = "\n".join(f"- {candidate}" for candidate in candidates)
    raise FileNotFoundError(f"Image does not exist. Checked:\n{checked}")


def resolve_output_path(output_path: str) -> Path:
    path = Path(output_path)
    if not path.is_absolute():
        path = OUTPUT_DIR / path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path.resolve()


# ---------------------------------------------------------
# MODEL
# ---------------------------------------------------------

DEVICE = 0 if torch.cuda.is_available() else -1

print("Using:", "CUDA GPU" if DEVICE == 0 else "CPU")
print("Loading Grounding DINO...")

detector = pipeline(
    task="zero-shot-object-detection",
    model=MODEL_ID,
    device=DEVICE,
    local_files_only=True,
)


# ---------------------------------------------------------
# DETECTION
# ---------------------------------------------------------

def detect(
    image: Image.Image,
    labels: list[str],
    normalization: dict[str, str],
    threshold: float,
) -> list[dict[str, Any]]:

    predictions = detector(
        image,
        candidate_labels=labels,
        threshold=threshold,
    )

    results: list[dict[str, Any]] = []

    for prediction in predictions:
        raw_label = str(prediction["label"]).lower().strip()

        category = normalization.get(
            raw_label,
            raw_label,
        )

        score = float(prediction["score"])
        box = prediction["box"]

        results.append({
            "category": category,
            "model_label": prediction["label"],
            "score": round(score, 4),

            "bbox": {
                "xmin": int(box["xmin"]),
                "ymin": int(box["ymin"]),
                "xmax": int(box["xmax"]),
                "ymax": int(box["ymax"]),
            },

            # Don't trust low-confidence results automatically.
            "needs_review": score < 0.35,
        })

    return results


# ---------------------------------------------------------
# IoU
# ---------------------------------------------------------

def iou(a: dict, b: dict) -> float:

    x1 = max(a["xmin"], b["xmin"])
    y1 = max(a["ymin"], b["ymin"])
    x2 = min(a["xmax"], b["xmax"])
    y2 = min(a["ymax"], b["ymax"])

    intersection = max(0, x2 - x1) * max(0, y2 - y1)

    area_a = (
        (a["xmax"] - a["xmin"])
        * (a["ymax"] - a["ymin"])
    )

    area_b = (
        (b["xmax"] - b["xmin"])
        * (b["ymax"] - b["ymin"])
    )

    union = area_a + area_b - intersection

    return intersection / union if union > 0 else 0.0


# ---------------------------------------------------------
# REMOVE DUPLICATE ALIASES
# podium + lectern etc.
# ---------------------------------------------------------

def remove_duplicates(
    detections: list[dict[str, Any]],
    iou_threshold: float = 0.50,
) -> list[dict[str, Any]]:

    detections = sorted(
        detections,
        key=lambda detection: detection["score"],
        reverse=True,
    )

    kept: list[dict[str, Any]] = []

    for detection in detections:

        duplicate = False

        for existing in kept:

            same_category = (
                existing["category"]
                == detection["category"]
            )

            overlap = iou(
                existing["bbox"],
                detection["bbox"],
            )

            if same_category and overlap >= iou_threshold:
                duplicate = True
                break

        if not duplicate:
            kept.append(detection)

    return kept


# ---------------------------------------------------------
# DRAW
# ---------------------------------------------------------

def draw_detections(
    image: Image.Image,
    detections: list[dict[str, Any]],
) -> Image.Image:

    output = image.copy()
    draw = ImageDraw.Draw(output)

    for detection in detections:

        box = detection["bbox"]
        category = detection["category"]
        score = detection["score"]

        coordinates = (
            box["xmin"],
            box["ymin"],
            box["xmax"],
            box["ymax"],
        )

        draw.rectangle(
            coordinates,
            outline="red",
            width=4,
        )

        label = f"{category} {score:.2f}"

        draw.text(
            (box["xmin"], max(0, box["ymin"] - 18)),
            label,
            fill="red",
        )

    return output


# ---------------------------------------------------------
# PROCESS IMAGE
# ---------------------------------------------------------

def process_image(image_path: str) -> dict[str, Any]:

    path = resolve_image_path(image_path)

    image = Image.open(path).convert("RGB")

    # -----------------------------------------------------
    # PASS 1
    #
    # Important event structures.
    # Lower threshold because transparent lecterns,
    # stages, and large structures are difficult.
    # -----------------------------------------------------

    structure_results = detect(
        image=image,
        labels=STRUCTURE_LABELS,
        normalization=STRUCTURE_NORMALIZATION,
        threshold=0.18,
    )

    # -----------------------------------------------------
    # PASS 2
    #
    # Easier/general objects.
    # -----------------------------------------------------

    general_results = detect(
        image=image,
        labels=GENERAL_LABELS,
        normalization=GENERAL_NORMALIZATION,
        threshold=0.30,
    )

    detections = structure_results + general_results

    detections = remove_duplicates(detections)

    detections.sort(
        key=lambda detection: detection["score"],
        reverse=True,
    )

    return {
        "image": str(path),
        "model": MODEL_ID,
        "detections": detections,
    }


# ---------------------------------------------------------
# MAIN
# ---------------------------------------------------------

def main() -> None:

    parser = argparse.ArgumentParser()

    parser.add_argument(
        "image",
        help="Path to event image",
    )

    parser.add_argument(
        "--output",
        default="detected.jpg",
        help="Output image path. Relative paths are saved under E:\\dev\\yolo\\outputs.",
    )

    parser.add_argument(
        "--json",
        default="detections.json",
        help="Output JSON path. Relative paths are saved under E:\\dev\\yolo\\outputs.",
    )

    args = parser.parse_args()

    output_path = resolve_output_path(args.output)
    json_path = resolve_output_path(args.json)

    result = process_image(args.image)

    print(
        json.dumps(
            result,
            indent=2,
        )
    )

    # Save JSON

    with open(
        json_path,
        "w",
        encoding="utf-8",
    ) as file:
        json.dump(
            result,
            file,
            indent=2,
        )

    # Save visualization

    image = Image.open(result["image"]).convert("RGB")

    visualization = draw_detections(
        image,
        result["detections"],
    )

    visualization.save(
        output_path,
        quality=95,
    )

    print(f"\nSaved image: {output_path}")
    print(f"Saved JSON: {json_path}")


if __name__ == "__main__":
    main()
