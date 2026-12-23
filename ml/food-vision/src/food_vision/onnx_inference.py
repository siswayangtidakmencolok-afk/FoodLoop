"""PyTorch-free ONNX Runtime CPU inference adapter for FoodLoop Food Vision V3.

This module intentionally does NOT import ``torch``, ``torchvision``, or
``food_vision.training``. It uses only Pillow, NumPy, and ``onnxruntime``
(``CPUExecutionProvider``).
"""

from __future__ import annotations

import io
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

import numpy as np
from PIL import Image, UnidentifiedImageError

# Verified V3 class index order: fresh=0, rotten=1, semi_fresh=2
V3_CLASS_ORDER: tuple[str, ...] = ("fresh", "rotten", "semi_fresh")
MODEL_NAME = "foodloop-freshness-classifier"
DEFAULT_MODEL_VERSION = "0.3.0-frozen-epoch3-onnx"
DEFAULT_DATASET_VERSION = "AgriFreshNET-prepared-v2"
SUPPORTED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}

RESIZE_SIZE = 256
CROP_SIZE = 224

# Decoding a JPEG/PNG allocates roughly 3 bytes per pixel (RGB) plus the decoder's
# own buffers, so a 4 MB upload can still be a 100 MP image. 40 MP keeps the worst
# case near ~120 MB of pixel data, which fits the 512 MB Render Free instance.
MAX_IMAGE_PIXELS = 40_000_000
IMAGE_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGE_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

SAFETY_LIMITATIONS: tuple[str, ...] = (
    "Visual appearance cannot establish microbiological safety.",
    "This model cannot detect invisible bacteria, pathogens, toxins, or unsafe storage history.",
    "Confidence values are uncalibrated raw softmax scores, not probabilities of food safety.",
    "ONNX preprocessing uses the 224x224 ImageNet candidate transform; original training transform parity is not yet verified.",
)


class OnnxInferenceError(Exception):
    """Base error for ONNX Food Vision inference."""


class OnnxModelNotFoundError(OnnxInferenceError, FileNotFoundError):
    """Raised when the ONNX model file does not exist."""


class OnnxInvalidModelError(OnnxInferenceError, ValueError):
    """Raised when the ONNX model cannot be loaded."""


class InvalidImageError(OnnxInferenceError, ValueError):
    """Raised when the input image is empty, corrupted, or an unsupported format."""


class ImageDimensionsTooLargeError(InvalidImageError):
    """Raised when an image decodes to more pixels than the service can safely hold."""


def _check_pixel_budget(width: int, height: int, max_pixels: int = MAX_IMAGE_PIXELS) -> None:
    """Reject oversized images from header dimensions, before any pixel decode."""
    if width <= 0 or height <= 0:
        raise InvalidImageError("Image has non-positive dimensions.")
    if width * height > max_pixels:
        raise ImageDimensionsTooLargeError(
            f"Image dimensions {width}x{height} exceed the {max_pixels}-pixel limit."
        )


@dataclass(frozen=True)
class LoadedOnnxModel:
    """Container for an ONNX Runtime CPU session loaded once into memory."""

    session: Any
    input_name: str
    output_name: str
    providers: tuple[str, ...]
    class_order: tuple[str, ...]
    model_name: str
    model_version: str
    dataset_version: str
    model_path: Path


def validate_and_load_rgb_image(
    image_source: Path | bytes | Image.Image,
    max_pixels: int = MAX_IMAGE_PIXELS,
) -> Image.Image:
    """Validate format/readability and return an RGB PIL Image without persisting to disk."""
    if isinstance(image_source, Image.Image):
        _check_pixel_budget(image_source.width, image_source.height, max_pixels)
        return image_source.convert("RGB")

    try:
        if isinstance(image_source, (bytes, bytearray)):
            if len(image_source) == 0:
                raise InvalidImageError("Empty image payload.")
            stream = io.BytesIO(image_source)
            with Image.open(stream) as img:
                if img.format not in SUPPORTED_IMAGE_FORMATS:
                    raise InvalidImageError(f"Unsupported image format: {img.format}")
                _check_pixel_budget(img.width, img.height, max_pixels)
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
                _check_pixel_budget(img.width, img.height, max_pixels)
                img.verify()
            with Image.open(path) as img:
                img.load()
                return img.convert("RGB")

        raise InvalidImageError(f"Unsupported image input type: {type(image_source).__name__}")
    except InvalidImageError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        raise InvalidImageError(f"Corrupted or unreadable image: {exc}") from exc


def preprocess_image_v3(image: Image.Image) -> np.ndarray:
    """Apply V3 candidate preprocessing: Resize(256) -> CenterCrop(224) -> RGB -> ImageNet norm.

    Returns a contiguous float32 tensor with shape ``(1, 3, 224, 224)``.
    """
    rgb = image.convert("RGB")
    w, h = rgb.size
    if w <= 0 or h <= 0:
        raise InvalidImageError("Image has non-positive dimensions.")

    if w < h:
        new_w = RESIZE_SIZE
        new_h = int(round(h * (RESIZE_SIZE / w)))
    else:
        new_h = RESIZE_SIZE
        new_w = int(round(w * (RESIZE_SIZE / h)))

    resized = rgb.resize((new_w, new_h), Image.Resampling.BILINEAR)
    left = (new_w - CROP_SIZE) // 2
    top = (new_h - CROP_SIZE) // 2
    cropped = resized.crop((left, top, left + CROP_SIZE, top + CROP_SIZE))

    arr = np.asarray(cropped, dtype=np.float32) / 255.0
    arr = (arr - IMAGE_MEAN) / IMAGE_STD
    chw = np.transpose(arr, (2, 0, 1))
    return np.ascontiguousarray(chw[None, ...], dtype=np.float32)


def load_onnx_model(
    model_path: str | Path,
    model_version: str = DEFAULT_MODEL_VERSION,
    dataset_version: str = DEFAULT_DATASET_VERSION,
) -> LoadedOnnxModel:
    """Load the ONNX model once using ONNX Runtime CPUExecutionProvider."""
    path = Path(model_path)
    if not path.is_file():
        raise OnnxModelNotFoundError(f"ONNX model not found: {path}")

    try:
        import onnxruntime as ort

        session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        input_name = session.get_inputs()[0].name
        output_name = session.get_outputs()[0].name
        providers = tuple(session.get_providers())
    except Exception as exc:
        raise OnnxInvalidModelError(f"Failed to load ONNX model {path}: {exc}") from exc

    return LoadedOnnxModel(
        session=session,
        input_name=input_name,
        output_name=output_name,
        providers=providers,
        class_order=V3_CLASS_ORDER,
        model_name=MODEL_NAME,
        model_version=model_version,
        dataset_version=dataset_version,
        model_path=path,
    )


def _softmax(logits: Sequence[float]) -> list[float]:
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


def logits_to_onnx_prediction(
    logits: Sequence[float],
    class_order: tuple[str, ...] = V3_CLASS_ORDER,
    model_version: str = DEFAULT_MODEL_VERSION,
    dataset_version: str = DEFAULT_DATASET_VERSION,
) -> dict[str, Any]:
    """Convert raw ONNX logits into an uncalibrated Food Vision prediction dict."""
    if len(logits) != len(class_order):
        raise ValueError(f"Expected {len(class_order)} logits, got {len(logits)}.")

    raw_logits = [float(x) for x in logits]
    probs = _softmax(raw_logits)
    class_scores = {label: round(prob, 6) for label, prob in zip(class_order, probs)}
    best_idx = max(range(len(probs)), key=lambda i: probs[i])
    predicted_label = class_order[best_idx]
    raw_confidence = round(probs[best_idx], 6)

    return {
        "model_name": MODEL_NAME,
        "model_version": model_version,
        "dataset_version": dataset_version,
        "runtime": "onnxruntime-cpu",
        "predicted_class": predicted_label,
        "raw_confidence": raw_confidence,
        "is_calibrated": False,
        "confidence_note": "Uncalibrated raw softmax score; not a probability of food safety.",
        "uncertainty_status": _uncertainty_from_confidence(raw_confidence),
        "class_scores": class_scores,
        "logits": [round(x, 6) for x in raw_logits],
        "class_order": list(class_order),
        "limitations": list(SAFETY_LIMITATIONS),
    }


def predict_onnx_image(
    loaded: LoadedOnnxModel,
    image_source: Path | bytes | Image.Image,
    max_pixels: int = MAX_IMAGE_PIXELS,
) -> dict[str, Any]:
    """Run ONNX Runtime CPU inference on a single image."""
    rgb = validate_and_load_rgb_image(image_source, max_pixels=max_pixels)
    tensor = preprocess_image_v3(rgb)
    outputs = loaded.session.run([loaded.output_name], {loaded.input_name: tensor})
    logits = np.asarray(outputs[0])[0].tolist()
    return logits_to_onnx_prediction(
        logits=logits,
        class_order=loaded.class_order,
        model_version=loaded.model_version,
        dataset_version=loaded.dataset_version,
    )
