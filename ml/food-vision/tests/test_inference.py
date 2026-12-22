"""Unit tests for the Food Vision V3 inference engine (no PyTorch weights required)."""

import io
import sys
from pathlib import Path
import pytest
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.inference import (
    CheckpointNotFoundError,
    InvalidImageError,
    V3_CLASS_ORDER,
    load_v3_model,
    logits_to_prediction,
    resolve_v3_class_order,
    validate_and_load_rgb_image,
)


def test_v3_class_index_mapping():
    assert V3_CLASS_ORDER == ("fresh", "semi_fresh", "rotten")
    assert V3_CLASS_ORDER[0] == "fresh"
    assert V3_CLASS_ORDER[1] == "semi_fresh"
    assert V3_CLASS_ORDER[2] == "rotten"
    assert resolve_v3_class_order(None) == ("fresh", "semi_fresh", "rotten")
    assert resolve_v3_class_order({"class_to_idx": {"semi_fresh": 1, "fresh": 0, "rotten": 2}}) == (
        "fresh",
        "semi_fresh",
        "rotten",
    )


def test_logits_to_prediction_mapping_and_uncalibrated_contract():
    # Index 1 is semi_fresh in V3 (after fix)
    pred_semi = logits_to_prediction([0.1, 4.5, 0.2])
    assert pred_semi["predicted_class"] == "semi_fresh"
    assert set(pred_semi["class_scores"].keys()) == {"fresh", "semi_fresh", "rotten"}
    assert pred_semi["is_calibrated"] is False
    assert "uncalibrated" in pred_semi["confidence_note"].lower()
    assert pred_semi["uncertainty_status"] == "low"

    # Index 2 is rotten in V3 (after fix)
    pred_rotten = logits_to_prediction([0.1, 0.2, 2.0])
    assert pred_rotten["predicted_class"] == "rotten"
    assert pred_rotten["class_scores"]["rotten"] > pred_rotten["class_scores"]["semi_fresh"]
    assert pred_rotten["class_scores"]["rotten"] > pred_rotten["class_scores"]["fresh"]


def test_invalid_image_handling(tmp_path: Path):
    with pytest.raises(InvalidImageError):
        validate_and_load_rgb_image(b"")

    with pytest.raises(InvalidImageError):
        validate_and_load_rgb_image(b"not-an-image")

    gif_buf = io.BytesIO()
    Image.new("RGB", (16, 16)).save(gif_buf, format="GIF")
    with pytest.raises(InvalidImageError):
        validate_and_load_rgb_image(gif_buf.getvalue())

    with pytest.raises(InvalidImageError):
        validate_and_load_rgb_image(tmp_path / "does_not_exist.jpg")

    # Valid JPEG bytes
    jpg_buf = io.BytesIO()
    Image.new("RGB", (32, 32), color=(100, 150, 50)).save(jpg_buf, format="JPEG")
    rgb = validate_and_load_rgb_image(jpg_buf.getvalue())
    assert rgb.mode == "RGB"
    assert rgb.size == (32, 32)


def test_missing_checkpoint_handling(tmp_path: Path):
    with pytest.raises(CheckpointNotFoundError):
        load_v3_model(tmp_path / "missing_best_checkpoint.pt")
