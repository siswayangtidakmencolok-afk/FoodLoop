"""Unit and local integration tests for the FastAPI Food Vision V3 ONNX service."""

import io
import sys
from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT))
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.onnx_inference import (
    LoadedOnnxModel,
    OnnxInferenceError,
    OnnxModelNotFoundError,
    V3_CLASS_ORDER,
    logits_to_onnx_prediction,
    validate_and_load_rgb_image,
)
from service.app import create_app

REAL_ONNX_PATH = Path(r"C:\Users\ASUS\FoodLoop-data\food-vision-models\foodloop_model_v3.onnx")


def _fake_loaded_onnx() -> LoadedOnnxModel:
    return LoadedOnnxModel(
        session=object(),
        input_name="input",
        output_name="output",
        providers=("CPUExecutionProvider",),
        class_order=V3_CLASS_ORDER,
        model_name="foodloop-freshness-classifier",
        model_version="0.3.0-frozen-epoch3-onnx",
        dataset_version="AgriFreshNET-prepared-v2",
        model_path=Path("fake/foodloop_model_v3.onnx"),
    )


def _sample_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color=(80, 180, 60)).save(buf, format="JPEG")
    return buf.getvalue()


def test_no_torch_imported():
    assert "torch" not in sys.modules
    assert "torchvision" not in sys.modules


def test_health_when_model_loaded():
    calls = 0

    def loader(_path):
        nonlocal calls
        calls += 1
        return _fake_loaded_onnx()

    app = create_app(model_path="fake/foodloop_model_v3.onnx", model_loader=loader)
    with TestClient(app) as client:
        res1 = client.get("/health")
        res2 = client.get("/health")
        assert res1.status_code == 200
        assert res2.status_code == 200
        body = res1.json()
        assert body["status"] == "ok"
        assert body["model_loaded"] is True
        assert body["runtime"] == "onnxruntime-cpu"
        assert body["providers"] == ["CPUExecutionProvider"]
        assert body["model_version"] == "0.3.0-frozen-epoch3-onnx"
    assert calls == 1


def test_health_when_model_load_fails():
    def failing_loader(_path):
        raise OnnxModelNotFoundError("ONNX model not found: missing.onnx")

    app = create_app(model_path="missing.onnx", model_loader=failing_loader)
    with TestClient(app) as client:
        res = client.get("/health")
        assert res.status_code == 503
        body = res.json()
        assert body["status"] == "unavailable"
        assert body["model_loaded"] is False


def test_predict_valid_mocked_and_single_startup_load():
    load_calls = 0

    def loader(_path):
        nonlocal load_calls
        load_calls += 1
        return _fake_loaded_onnx()

    def fake_predictor(loaded, raw_bytes):
        validate_and_load_rgb_image(raw_bytes)
        return logits_to_onnx_prediction([0.1, 4.0, 0.2], class_order=loaded.class_order)

    app = create_app(
        model_path="fake/foodloop_model_v3.onnx",
        model_loader=loader,
        predictor=fake_predictor,
    )
    img_bytes = _sample_jpeg_bytes()
    with TestClient(app) as client:
        r1 = client.post("/predict", files={"image": ("test.jpg", img_bytes, "image/jpeg")})
        r2 = client.post("/predict", files={"image": ("test2.jpg", img_bytes, "image/jpeg")})
        assert r1.status_code == 200
        assert r2.status_code == 200
        body = r1.json()
        assert body["ok"] is True
        assert body["predicted_class"] == "rotten"
        assert body["is_calibrated"] is False
        assert isinstance(body["inference_time_ms"], float)
        assert set(body["class_scores"].keys()) == {"fresh", "rotten", "semi_fresh"}
        assert len(body["limitations"]) >= 1
    assert load_calls == 1


def test_predict_invalid_image():
    def fake_predictor(loaded, raw_bytes):
        validate_and_load_rgb_image(raw_bytes)
        return logits_to_onnx_prediction([1.0, 0.0, 0.0])

    app = create_app(
        model_path="fake/foodloop_model_v3.onnx",
        model_loader=lambda _p: _fake_loaded_onnx(),
        predictor=fake_predictor,
    )
    with TestClient(app) as client:
        res = client.post("/predict", files={"image": ("bad.jpg", b"not-an-image", "image/jpeg")})
        assert res.status_code == 400
        assert res.json()["error"] == "invalid_image"


def test_predict_unavailable_model_and_inference_error():
    app_unavail = create_app(
        model_path="missing.onnx",
        model_loader=lambda _p: (_ for _ in ()).throw(OnnxModelNotFoundError("missing")),
    )
    with TestClient(app_unavail) as client:
        res = client.post("/predict", files={"image": ("test.jpg", _sample_jpeg_bytes(), "image/jpeg")})
        assert res.status_code == 503
        assert res.json()["error"] == "model_unavailable"

    def broken_predictor(_loaded, _bytes):
        raise OnnxInferenceError("ONNX runtime failure")

    app_fail = create_app(
        model_path="fake.onnx",
        model_loader=lambda _p: _fake_loaded_onnx(),
        predictor=broken_predictor,
    )
    with TestClient(app_fail) as client:
        res = client.post("/predict", files={"image": ("test.jpg", _sample_jpeg_bytes(), "image/jpeg")})
        assert res.status_code == 502
        assert res.json()["error"] == "inference_failed"


def test_predict_oversized_upload_rejected():
    app = create_app(
        model_path="fake/foodloop_model_v3.onnx",
        model_loader=lambda _p: _fake_loaded_onnx(),
        max_upload_bytes=100,
    )
    with TestClient(app) as client:
        res = client.post("/predict", files={"image": ("big.jpg", b"x" * 101, "image/jpeg")})
        assert res.status_code == 413
        assert res.json()["error"] == "image_too_large"


@pytest.mark.skipif(not REAL_ONNX_PATH.is_file(), reason="Real ONNX model not present on this machine")
def test_real_onnx_service_health_and_predict(monkeypatch):
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(REAL_ONNX_PATH))
    app = create_app()
    with TestClient(app) as client:
        h = client.get("/health")
        assert h.status_code == 200
        assert h.json()["model_loaded"] is True
        assert h.json()["providers"] == ["CPUExecutionProvider"]

        p = client.post("/predict", files={"image": ("sample.jpg", _sample_jpeg_bytes(), "image/jpeg")})
        assert p.status_code == 200
        body = p.json()
        assert body["ok"] is True
        assert body["predicted_class"] in V3_CLASS_ORDER
        assert body["is_calibrated"] is False
        assert body["inference_time_ms"] >= 0
        assert "torch" not in sys.modules

