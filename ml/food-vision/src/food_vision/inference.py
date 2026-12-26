"""Reusable CPU inference engine for the frozen FoodLoop Food Vision V3 model.

PyTorch is imported lazily via :mod:`food_vision.training` so this module can be
imported and tested on a laptop without PyTorch installed.
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

from PIL import Image, UnidentifiedImageError

from .training import build_model, build_transforms, load_checkpoint, require_torch
from .training_spec import CROP_SIZE, RESIZE_SIZE, TrainingConfig

# Food Vision V3 frozen checkpoint class index order, verified empirically against the
# exported ONNX graph (see README "Phase 5C"): fresh=0, rotten=1, semi_fresh=2.
# This deliberately differs from training_spec.CANONICAL_LABELS: the trained head's own
# order is authoritative, and scoring both candidates on the validation split showed the
# canonical order collapses macro-F1 to ~0.33 while this order reproduces ~0.96.
V3_CLASS_ORDER: tuple[str, ...] = ("fresh", "rotten", "semi_fresh")
MODEL_NAME = "foodloop-freshness-classifier"
DEFAULT_MODEL_VERSION = "0.3.0-frozen-epoch3"
DEFAULT_DATASET_VERSION = "AgriFreshNET-prepared-v2"
SUPPORTED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}

SAFETY_LIMITATIONS: tuple[str, ...] = (
    "Visual appearance cannot establish microbiological safety.",
    "This model cannot detect invisible bacteria, pathogens, toxins, or unsafe storage history.",
    "Confidence values are uncalibrated raw softmax scores, not probabilities of food safety.",
    "Trained only on 24 AgriFreshNET fruit and vegetable classes with 3 visual labels (fresh, rotten, semi_fresh).",
)


class InferenceError(Exception):
    """Base error for Food Vision inference."""


class CheckpointNotFoundError(InferenceError, FileNotFoundError):
    """Raised when the model checkpoint file does not exist."""


class InvalidCheckpointError(InferenceError, ValueError):
    """Raised when the checkpoint payload cannot be loaded or is malformed."""


class InvalidImageError(InferenceError, ValueError):
    """Raised when the input image is empty, corrupted, or an unsupported format."""


@dataclass(frozen=True)
class LoadedFoodVisionModel:
    """Container for a checkpoint loaded once into memory for repeated inference."""

    model: Any
    eval_transform: Any
    class_order: tuple[str, ...]
    model_name: str
    model_version: str
    dataset_version: str
    epoch: int | None
    checkpoint_path: Path


def resolve_v3_class_order(payload: dict[str, Any] | None = None) -> tuple[str, ...]:
    """Resolve class index order, preferring the checkpoint's own recorded order.

    The checkpoint's ``classes``/``class_to_idx`` describe the trained head and are
    authoritative; ``V3_CLASS_ORDER`` is only the fallback when the checkpoint records
    no usable mapping.
    """
    if not payload:
        return V3_CLASS_ORDER

    raw_classes = payload.get("classes")
    if isinstance(raw_classes, (list, tuple)) and sorted(str(c) for c in raw_classes) == sorted(V3_CLASS_ORDER):
        return tuple(str(c) for c in raw_classes)

    raw_map = payload.get("class_to_idx")
    if isinstance(raw_map, dict) and set(raw_map.keys()) == set(V3_CLASS_ORDER):
        ordered = tuple(k for k, _ in sorted(raw_map.items(), key=lambda kv: int(kv[1])))
        if len(ordered) == len(V3_CLASS_ORDER):
            return ordered

    return V3_CLASS_ORDER


def validate_and_load_rgb_image(image_source: Path | bytes | Image.Image) -> Image.Image:
    """Validate format/readability and return an RGB PIL Image without persisting to disk."""
    if isinstance(image_source, Image.Image):
        return image_source.convert("RGB")

    try:
        if isinstance(image_source, (bytes, bytearray)):
            if len(image_source) == 0:
                raise InvalidImageError("Empty image payload.")
            stream = io.BytesIO(image_source)
            with Image.open(stream) as img:
                if img.format not in SUPPORTED_IMAGE_FORMATS:
                    raise InvalidImageError(f"Unsupported image format: {img.format}")
                img.verify()
            stream.seek(0)
            with Image.open(stream) as img:
                img.load()
                return img.convert("RGB")

        if isinstance(image_source, (str, Path)):
            path = Path(image_source)
            if not path.is_file():
                raise InvalidImageError(f"Image file not found: {path}")
            if path.stat().st_size == 0:
                raise InvalidImageError(f"Empty image file: {path}")
            with Image.open(path) as img:
                if img.format not in SUPPORTED_IMAGE_FORMATS:
                    raise InvalidImageError(f"Unsupported image format: {img.format}")
                img.verify()
            with Image.open(path) as img:
                img.load()
                return img.convert("RGB")

        raise InvalidImageError(f"Unsupported image input type: {type(image_source).__name__}")
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidImageError(f"Corrupted or unreadable image: {exc}") from exc


def load_v3_model(
    checkpoint_path: str | Path,
    model_version: str = DEFAULT_MODEL_VERSION,
    dataset_version: str = DEFAULT_DATASET_VERSION,
) -> LoadedFoodVisionModel:
    """Load the frozen MobileNetV3-Small V3 checkpoint once for CPU inference."""
    ckpt = Path(checkpoint_path)
    if not ckpt.is_file():
        raise CheckpointNotFoundError(f"Checkpoint not found: {ckpt}")

    config = TrainingConfig(
        architecture="mobilenet_v3_small",
        model_version=model_version,
        dataset_version=dataset_version,
        image_size=CROP_SIZE,
        resize_size=RESIZE_SIZE,
        pretrained=False,
        freeze_backbone_epochs=0,
        device="cpu",
    )

    try:
        model = build_model(config, num_classes=len(V3_CLASS_ORDER))
        payload = load_checkpoint(ckpt, model, map_location="cpu")
    except Exception as exc:
        raise InvalidCheckpointError(f"Failed to load checkpoint {ckpt}: {exc}") from exc

    model.eval()
    _, eval_transform = build_transforms(config)
    class_order = resolve_v3_class_order(payload if isinstance(payload, dict) else None)
    epoch = payload.get("epoch") if isinstance(payload, dict) else None

    return LoadedFoodVisionModel(
        model=model,
        eval_transform=eval_transform,
        class_order=class_order,
        model_name=MODEL_NAME,
        model_version=model_version,
        dataset_version=dataset_version,
        epoch=int(epoch) if epoch is not None else None,
        checkpoint_path=ckpt,
    )


def _softmax(logits: Sequence[float]) -> list[float]:
    if not logits:
        raise ValueError("Logits must not be empty.")
    max_val = max(logits)
    exps = [math.exp(x - max_val) for x in logits]
    total = sum(exps)
    return [e / total for e in exps]


def _uncertainty_from_confidence(raw_confidence: float) -> str:
    if raw_confidence >= 0.85:
        return "low"
    if raw_confidence >= 0.60:
        return "medium"
    return "high"


def logits_to_prediction(
    logits: Sequence[float],
    class_order: tuple[str, ...] = V3_CLASS_ORDER,
    model_version: str = DEFAULT_MODEL_VERSION,
    dataset_version: str = DEFAULT_DATASET_VERSION,
    epoch: int | None = 3,
) -> dict[str, Any]:
    """Convert raw model logits into a structured, uncalibrated Food Vision prediction."""
    if len(logits) != len(class_order):
        raise ValueError(f"Expected {len(class_order)} logits, got {len(logits)}.")

    probs = _softmax([float(x) for x in logits])
    class_scores = {
        label: round(prob, 6) for label, prob in zip(class_order, probs)
    }
    best_idx = max(range(len(probs)), key=lambda i: probs[i])
    predicted_label = class_order[best_idx]
    raw_confidence = round(probs[best_idx], 6)

    return {
        "model_name": MODEL_NAME,
        "model_version": model_version,
        "dataset_version": dataset_version,
        "checkpoint_epoch": epoch,
        "predicted_class": predicted_label,
        "raw_confidence": raw_confidence,
        "is_calibrated": False,
        "confidence_note": "Uncalibrated raw softmax score; not a probability of food safety.",
        "uncertainty_status": _uncertainty_from_confidence(raw_confidence),
        "class_scores": class_scores,
        "class_order": list(class_order),
        "limitations": list(SAFETY_LIMITATIONS),
    }


def predict_image(
    loaded: LoadedFoodVisionModel,
    image_source: Path | bytes | Image.Image,
) -> dict[str, Any]:
    """Run CPU inference on a single image using an already-loaded V3 model."""
    torch, _ = require_torch()
    rgb_image = validate_and_load_rgb_image(image_source)
    tensor = loaded.eval_transform(rgb_image).unsqueeze(0)

    with torch.no_grad():
        logits_tensor = loaded.model(tensor)
        logits = logits_tensor[0].detach().cpu().tolist()

    return logits_to_prediction(
        logits=logits,
        class_order=loaded.class_order,
        model_version=loaded.model_version,
        dataset_version=loaded.dataset_version,
        epoch=loaded.epoch,
    )
