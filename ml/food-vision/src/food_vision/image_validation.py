"""Streaming single-image validation using Pillow."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from PIL import Image, UnidentifiedImageError

SUPPORTED_FORMATS = {"JPEG", "PNG", "WEBP"}


@dataclass(frozen=True)
class ImageValidationResult:
    relative_path: str
    is_valid: bool
    format_name: str | None
    width: int | None
    height: int | None
    pixel_count: int | None
    file_size_bytes: int
    error: str | None = None


def validate_image_file(file_path: Path, relative_path: str | None = None) -> ImageValidationResult:
    """Validate a single image file without retaining pixel buffers in memory."""
    rel = relative_path or file_path.name
    try:
        file_size = file_path.stat().st_size
    except OSError as exc:
        return ImageValidationResult(rel, False, None, None, None, None, 0, f"unreadable: {exc}")

    if file_size == 0:
        return ImageValidationResult(rel, False, None, None, None, None, 0, "empty_file")

    try:
        with Image.open(file_path) as img:
            fmt = img.format
            if fmt not in SUPPORTED_FORMATS:
                return ImageValidationResult(rel, False, fmt, None, None, None, file_size, f"unsupported_format: {fmt}")
            img.verify()

        # Re-open to decode pixels and confirm dimensions
        with Image.open(file_path) as img:
            img.load()
            width, height = img.size
            if width <= 0 or height <= 0:
                return ImageValidationResult(rel, False, fmt, width, height, 0, file_size, "invalid_dimensions")
            return ImageValidationResult(rel, True, fmt, width, height, width * height, file_size, None)
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
        return ImageValidationResult(rel, False, None, None, None, None, file_size, f"corrupted_or_invalid: {exc}")
