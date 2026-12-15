"""Tests for single-image validation."""

import sys
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.image_validation import validate_image_file


def test_valid_images(tmp_path: Path):
    for ext, fmt in [("a.jpg", "JPEG"), ("b.png", "PNG"), ("c.webp", "WEBP")]:
        p = tmp_path / ext
        Image.new("RGB", (32, 24), color=(120, 200, 80)).save(p, format=fmt)
        res = validate_image_file(p, ext)
        assert res.is_valid is True
        assert res.format_name == fmt
        assert res.width == 32
        assert res.height == 24
        assert res.pixel_count == 768


def test_corrupted_and_unsupported_images(tmp_path: Path):
    corrupt = tmp_path / "bad.jpg"
    corrupt.write_bytes(b"not-a-real-jpeg")
    res_bad = validate_image_file(corrupt)
    assert res_bad.is_valid is False
    assert res_bad.error is not None

    empty = tmp_path / "empty.png"
    empty.write_bytes(b"")
    res_empty = validate_image_file(empty)
    assert res_empty.is_valid is False
    assert res_empty.error == "empty_file"

    gif = tmp_path / "anim.gif"
    Image.new("RGB", (10, 10)).save(gif, format="GIF")
    res_gif = validate_image_file(gif)
    assert res_gif.is_valid is False
    assert "unsupported_format" in (res_gif.error or "")
