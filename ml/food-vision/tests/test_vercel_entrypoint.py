"""Tests for the Vercel Python Runtime entrypoint (``ml/food-vision/main.py``).

No network access is required: every download is redirected to a ``file://`` URI, the
technique already used by ``test_fetch_model.py``. The FastAPI lifespan is also stubbed,
because importing ``main`` builds ``app`` and entering ``TestClient`` runs the lifespan,
which would otherwise provision the real 6.09 MB ONNX graph.
"""

import hashlib
import io
import os
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
for _candidate in (PACKAGE_ROOT, PACKAGE_ROOT / "src"):
    if str(_candidate) not in sys.path:
        sys.path.insert(0, str(_candidate))

import main as vercel_entry  # noqa: E402
from food_vision.onnx_inference import (  # noqa: E402
    V3_CLASS_ORDER,
    LoadedOnnxModel,
    OnnxModelNotFoundError,
)

RESOLVED_MODEL_PATH = Path("resolved") / "foodloop_model_v3.onnx"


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
        model_path=RESOLVED_MODEL_PATH,
    )


def _sample_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (32, 32), color=(80, 180, 60)).save(buf, format="JPEG")
    return buf.getvalue()


@pytest.fixture(autouse=True)
def _clear_model_env(monkeypatch):
    """Keep the host environment from leaking into configuration defaults."""
    for name in (
        "FOOD_VISION_ONNX_PATH",
        "FOOD_VISION_MODEL_URL",
        "FOOD_VISION_MODEL_SHA256",
        "FOOD_VISION_API_KEY",
    ):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def stubbed_model(monkeypatch):
    """Stub provisioning plus ONNX loading so ``app`` starts without a real model file."""
    seen: list[Path] = []

    def fake_ensure() -> Path:
        return RESOLVED_MODEL_PATH

    def fake_loader(path):
        seen.append(path)
        return _fake_loaded_onnx()

    monkeypatch.setattr(vercel_entry, "ensure_onnx_file", fake_ensure)
    # ``load_onnx_model`` is imported inside ``_load_onnx_model`` so the build command does
    # not pull onnxruntime into its import graph; the seam to replace is the wrapper.
    monkeypatch.setattr(vercel_entry, "_load_onnx_model", fake_loader)
    return seen


# --- application contract ---------------------------------------------------


def test_entrypoint_exposes_fastapi_app():
    assert isinstance(vercel_entry.app, FastAPI)


def test_entrypoint_keeps_health_and_predict_routes():
    routes = {
        (route.path, method)
        for route in vercel_entry.app.routes
        for method in getattr(route, "methods", set())
    }
    assert ("/health", "GET") in routes
    assert ("/predict", "POST") in routes


def test_entrypoint_health_reports_loaded_model(stubbed_model):
    with TestClient(vercel_entry.app) as client:
        res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["providers"] == ["CPUExecutionProvider"]
    assert body["model_version"] == "0.3.0-frozen-epoch3-onnx"
    assert body["auth_required"] is False


def test_entrypoint_lifespan_loads_the_resolved_path(stubbed_model):
    with TestClient(vercel_entry.app) as client:
        assert client.get("/health").status_code == 200
    assert stubbed_model == [RESOLVED_MODEL_PATH]


def test_entrypoint_health_reports_unavailable_model(monkeypatch):
    def failing() -> Path:
        raise OnnxModelNotFoundError("ONNX model not found: missing.onnx")

    monkeypatch.setattr(vercel_entry, "ensure_onnx_file", failing)
    with TestClient(vercel_entry.app) as client:
        res = client.get("/health")
    assert res.status_code == 503
    assert res.json()["status"] == "unavailable"
    assert res.json()["model_loaded"] is False


def test_entrypoint_predict_still_requires_bearer_key(stubbed_model, monkeypatch):
    monkeypatch.setenv("FOOD_VISION_API_KEY", "vercel-secret")
    with TestClient(vercel_entry.app) as client:
        assert client.get("/health").json()["auth_required"] is True
        res = client.post(
            "/predict", files={"image": ("t.jpg", _sample_jpeg_bytes(), "image/jpeg")}
        )
    assert res.status_code == 401
    assert res.json()["error"] == "unauthorized"


# --- configuration defaults -------------------------------------------------


def test_model_url_defaults_to_published_release_asset():
    assert vercel_entry.DEFAULT_MODEL_URL == (
        "https://github.com/siswayangtidakmencolok-afk/FoodLoop/releases/download/"
        "food-vision-v3-model-v1.0.0/foodloop_model_v3.onnx"
    )
    assert vercel_entry.model_url() == vercel_entry.DEFAULT_MODEL_URL


def test_model_url_env_override_wins(monkeypatch):
    monkeypatch.setenv("FOOD_VISION_MODEL_URL", "https://example.test/custom.onnx")
    assert vercel_entry.model_url() == "https://example.test/custom.onnx"


def test_model_sha256_defaults_to_audited_digest():
    assert vercel_entry.model_sha256() == (
        "48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729"
    )


def test_model_sha256_env_override_is_normalized(monkeypatch):
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", "  " + "A" * 64 + "  ")
    assert vercel_entry.model_sha256() == "a" * 64


# --- model path resolution --------------------------------------------------


def test_resolve_onnx_path_prefers_explicit_env(monkeypatch, tmp_path):
    explicit = tmp_path / "explicit.onnx"
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(explicit))
    assert vercel_entry.resolve_onnx_path() == explicit


def test_resolve_onnx_path_prefers_bundled_artifacts_when_present(monkeypatch, tmp_path):
    bundled = tmp_path / "artifacts" / "foodloop_model_v3.onnx"
    bundled.parent.mkdir()
    bundled.write_bytes(b"bundled")
    monkeypatch.setattr(vercel_entry, "BUNDLED_ONNX_PATH", bundled)
    assert vercel_entry.resolve_onnx_path() == bundled


def test_resolve_onnx_path_falls_back_to_writable_temp(monkeypatch, tmp_path):
    monkeypatch.setattr(vercel_entry, "BUNDLED_ONNX_PATH", tmp_path / "absent.onnx")
    scratch = tmp_path / "tmp-model.onnx"
    monkeypatch.setattr(vercel_entry, "SCRATCH_ONNX_PATH", scratch)
    assert vercel_entry.resolve_onnx_path() == scratch


# --- verification and download ---------------------------------------------


def test_verified_or_downloaded_accepts_existing_matching_file(monkeypatch, tmp_path):
    target = tmp_path / "model.onnx"
    target.write_bytes(b"onnx-graph")
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", hashlib.sha256(b"onnx-graph").hexdigest())
    monkeypatch.setattr(vercel_entry, "model_url", lambda: pytest.fail("must not download"))
    assert vercel_entry.verified_or_downloaded(target) == target


def test_verified_or_downloaded_replaces_corrupt_file(monkeypatch, tmp_path):
    target = tmp_path / "model.onnx"
    target.write_bytes(b"corrupt-bytes")
    payload = b"good-graph"
    source = tmp_path / "source.bin"
    source.write_bytes(payload)
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", hashlib.sha256(payload).hexdigest())
    monkeypatch.setattr(vercel_entry, "model_url", lambda: source.as_uri())

    assert vercel_entry.verified_or_downloaded(target) == target
    assert target.read_bytes() == payload


def test_verified_or_downloaded_propagates_hash_mismatch(monkeypatch, tmp_path):
    target = tmp_path / "model.onnx"
    source = tmp_path / "source.bin"
    source.write_bytes(b"tampered")
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", "0" * 64)
    monkeypatch.setattr(vercel_entry, "model_url", lambda: source.as_uri())

    with pytest.raises(ValueError, match="SHA-256 mismatch"):
        vercel_entry.verified_or_downloaded(target)
    assert not target.exists()
    assert not target.with_suffix(".onnx.part").exists()


# --- read-only bundle fallback ---------------------------------------------


def test_ensure_onnx_file_falls_back_to_temp_on_unwritable_bundle(monkeypatch, tmp_path):
    bundled = tmp_path / "artifacts" / "foodloop_model_v3.onnx"
    scratch = tmp_path / "tmp-model.onnx"
    monkeypatch.setattr(vercel_entry, "resolve_onnx_path", lambda: bundled)
    monkeypatch.setattr(vercel_entry, "SCRATCH_ONNX_PATH", scratch)

    calls: list[Path] = []

    def fake_verify(dest):
        calls.append(dest)
        if dest == bundled:
            raise OSError("Read-only file system")
        dest.write_bytes(b"scratch")
        return dest

    monkeypatch.setattr(vercel_entry, "verified_or_downloaded", fake_verify)

    assert vercel_entry.ensure_onnx_file() == scratch
    assert calls == [bundled, scratch]


def test_ensure_onnx_file_does_not_retry_when_already_in_temp(monkeypatch, tmp_path):
    scratch = tmp_path / "tmp-model.onnx"
    monkeypatch.setattr(vercel_entry, "resolve_onnx_path", lambda: scratch)
    monkeypatch.setattr(vercel_entry, "SCRATCH_ONNX_PATH", scratch)

    def failing(_dest):
        raise OSError("network unreachable")

    monkeypatch.setattr(vercel_entry, "verified_or_downloaded", failing)
    with pytest.raises(OSError, match="network unreachable"):
        vercel_entry.ensure_onnx_file()


# --- build command ---------------------------------------------------------


def test_build_model_provisions_and_verifies(monkeypatch, tmp_path, capsys):
    target = tmp_path / "artifacts" / "foodloop_model_v3.onnx"
    payload = b"onnx-graph-bytes"
    source = tmp_path / "source.bin"
    source.write_bytes(payload)
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", hashlib.sha256(payload).hexdigest())
    monkeypatch.setattr(vercel_entry, "model_url", lambda: source.as_uri())

    assert vercel_entry._build_model() == 0
    assert target.read_bytes() == payload
    captured = capsys.readouterr()
    assert "Model verified" in captured.out
    assert str(target) in captured.out


def test_build_model_is_idempotent(monkeypatch, tmp_path):
    target = tmp_path / "model.onnx"
    payload = b"onnx-graph-bytes"
    target.write_bytes(payload)
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", hashlib.sha256(payload).hexdigest())
    monkeypatch.setattr(vercel_entry, "model_url", lambda: pytest.fail("must not download"))

    assert vercel_entry._build_model() == 0


def test_build_model_fails_without_a_reachable_source(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(tmp_path / "model.onnx"))
    monkeypatch.setattr(vercel_entry, "model_url", lambda: (tmp_path / "absent.bin").as_uri())

    assert vercel_entry._build_model() == 1
    assert "Model provisioning failed" in capsys.readouterr().err


def test_build_model_fails_on_hash_mismatch(monkeypatch, tmp_path):
    source = tmp_path / "source.bin"
    source.write_bytes(b"tampered")
    target = tmp_path / "model.onnx"
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", "0" * 64)
    monkeypatch.setattr(vercel_entry, "model_url", lambda: source.as_uri())

    assert vercel_entry._build_model() == 1
    assert not target.exists()


_BUILD_IMPORT_PROBE = """
import runpy
import sys

sys.argv = ["main.py", "--fetch-model"]
try:
    runpy.run_path(r"{main}", run_name="__main__")
except SystemExit as exc:
    print("exit", exc.code)
print("fastapi", "fastapi" in sys.modules)
print("onnxruntime", "onnxruntime" in sys.modules)
print("service.app", "service.app" in sys.modules)
"""


def test_build_command_does_not_import_the_runtime_stack(tmp_path):
    """The Build Command must fail on model provisioning, not on a runtime import error."""
    payload = b"onnx-graph-bytes"
    source = tmp_path / "source.bin"
    source.write_bytes(payload)
    target = tmp_path / "artifacts" / "foodloop_model_v3.onnx"
    env = {
        **os.environ,
        "FOOD_VISION_ONNX_PATH": str(target),
        "FOOD_VISION_MODEL_URL": source.as_uri(),
        "FOOD_VISION_MODEL_SHA256": hashlib.sha256(payload).hexdigest(),
    }

    result = subprocess.run(
        [
            sys.executable,
            "-c",
            _BUILD_IMPORT_PROBE.format(main=PACKAGE_ROOT / "main.py"),
        ],
        cwd=str(PACKAGE_ROOT),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )

    assert result.returncode == 0, result.stderr
    assert "exit 0" in result.stdout
    assert "fastapi False" in result.stdout
    assert "onnxruntime False" in result.stdout
    assert "service.app False" in result.stdout
    assert target.read_bytes() == payload
