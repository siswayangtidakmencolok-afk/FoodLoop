"""Tests for the PyTorch-free ONNX Runtime CPU inference adapter."""

import io
import sys
from pathlib import Path
import numpy as np
import pytest
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

import food_vision.onnx_inference as onnx_inf
from food_vision.onnx_inference import (
    InvalidImageError,
    OnnxModelNotFoundError,
    V3_CLASS_ORDER,
    load_onnx_model,
    logits_to_onnx_prediction,
    preprocess_image_v3,
    predict_onnx_image,
)

REAL_ONNX_PATH = Path(r"C:\Users\ASUS\FoodLoop-data\food-vision-models\foodloop_model_v3.onnx")


def test_no_torch_imported():
    assert "torch" not in sys.modules
    assert "torchvision" not in sys.modules


def test_preprocess_image_v3_shape_and_dtype():
    img = Image.new("RGB", (512, 384), color=(120, 180, 60))
    tensor = preprocess_image_v3(img)
    assert tensor.shape == (1, 3, 224, 224)
    assert tensor.dtype == np.float32
    assert np.isfinite(tensor).all()


def test_v3_class_order_and_uncalibrated_contract():
    assert V3_CLASS_ORDER == ("fresh", "rotten", "semi_fresh")
    pred = logits_to_onnx_prediction([0.1, 4.2, 0.3])
    assert pred["predicted_class"] == "rotten"
    assert pred["is_calibrated"] is False
    assert "uncalibrated" in pred["confidence_note"].lower()
    assert set(pred["class_scores"].keys()) == {"fresh", "rotten", "semi_fresh"}
    assert len(pred["logits"]) == 3
    assert pred["runtime"] == "onnxruntime-cpu"


def test_missing_onnx_and_invalid_image(tmp_path: Path):
    with pytest.raises(OnnxModelNotFoundError):
        load_onnx_model(tmp_path / "missing.onnx")

    with pytest.raises(InvalidImageError):
        onnx_inf.validate_and_load_rgb_image(b"")

    with pytest.raises(InvalidImageError):
        onnx_inf.validate_and_load_rgb_image(b"not-an-image")


def test_pixel_budget_rejects_oversized_dimensions():
    big = Image.new("RGB", (200, 200), color=(10, 20, 30))
    with pytest.raises(onnx_inf.ImageDimensionsTooLargeError):
        onnx_inf.validate_and_load_rgb_image(big, max_pixels=100)
    # The error is a subclass of InvalidImageError so existing 400 handling still applies.
    assert issubclass(onnx_inf.ImageDimensionsTooLargeError, InvalidImageError)

    ok = onnx_inf.validate_and_load_rgb_image(big, max_pixels=40_000)
    assert ok.size == (200, 200)


def test_pixel_budget_rejects_oversized_encoded_image():
    buf = io.BytesIO()
    Image.new("RGB", (400, 400), color=(10, 20, 30)).save(buf, format="PNG")
    with pytest.raises(onnx_inf.ImageDimensionsTooLargeError):
        onnx_inf.validate_and_load_rgb_image(buf.getvalue(), max_pixels=1000)


def test_default_pixel_budget_is_bounded():
    assert onnx_inf.MAX_IMAGE_PIXELS == 40_000_000
    # 40 MP at 3 bytes/pixel is ~120 MB, which fits the 512 MB Render Free instance.
    assert onnx_inf.MAX_IMAGE_PIXELS * 3 < 512 * 1024 * 1024


@pytest.mark.skipif(not REAL_ONNX_PATH.is_file(), reason="Real ONNX model not present on this machine")
def test_real_onnx_model_cpu_inference():
    loaded = load_onnx_model(REAL_ONNX_PATH)
    assert "CPUExecutionProvider" in loaded.providers
    buf = io.BytesIO()
    Image.new("RGB", (300, 300), color=(90, 190, 70)).save(buf, format="JPEG")
    res = predict_onnx_image(loaded, buf.getvalue())
    assert res["predicted_class"] in V3_CLASS_ORDER
    assert abs(sum(res["class_scores"].values()) - 1.0) < 1e-4
    assert res["is_calibrated"] is False
    assert "torch" not in sys.modules
