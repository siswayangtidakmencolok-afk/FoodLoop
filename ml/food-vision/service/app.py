"""Minimal FastAPI inference service for FoodLoop Food Vision V3 (ONNX Runtime CPU).

Deployment notes (Render Free or any container):
- ``FOOD_VISION_ONNX_PATH`` (optional) points at the exported ONNX file. It defaults to
  ``artifacts/foodloop_model_v3.onnx``, the same destination ``service/fetch_model.py``
  writes to, so a build that downloads the model needs no extra configuration.
- ``FOOD_VISION_API_KEY`` (optional) enables ``Authorization: Bearer <key>`` on
  ``/predict``. When unset the endpoint stays open so local development works.
- ``PORT`` is honoured by ``__main__`` so a platform-assigned port is used.
"""

from __future__ import annotations

import hmac
import os
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Callable, Mapping

from fastapi import FastAPI, File, Header, UploadFile
from fastapi.responses import JSONResponse

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PACKAGE_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from food_vision.onnx_inference import (
    MAX_IMAGE_PIXELS,
    ImageDimensionsTooLargeError,
    InvalidImageError,
    LoadedOnnxModel,
    OnnxInferenceError,
    load_onnx_model,
    predict_onnx_image,
)

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 4 MB, matching FoodLoop Food Check
DEFAULT_PORT = 8000
# Must stay identical to service/fetch_model.py DEFAULT_DEST so the build step and the
# runtime agree without requiring FOOD_VISION_ONNX_PATH to be set on the platform.
DEFAULT_ONNX_PATH = PACKAGE_ROOT / "artifacts" / "foodloop_model_v3.onnx"


def resolve_port(env: Mapping[str, str] | None = None) -> int:
    """Return the platform-assigned PORT, falling back to DEFAULT_PORT when unusable."""
    raw = (env if env is not None else os.environ).get("PORT", "").strip()
    if not raw:
        return DEFAULT_PORT
    try:
        port = int(raw)
    except ValueError:
        return DEFAULT_PORT
    return port if 0 < port < 65536 else DEFAULT_PORT


def _unauthorized() -> JSONResponse:
    return JSONResponse(
        status_code=401,
        content={"ok": False, "error": "unauthorized", "message": "Missing or invalid API key."},
        headers={"WWW-Authenticate": "Bearer"},
    )


def _authorized(authorization: str | None, expected_key: str) -> bool:
    """Constant-time Bearer check; an unset key disables auth (local development)."""
    if not expected_key:
        return True
    if not authorization:
        return False
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        return False
    return hmac.compare_digest(token.strip(), expected_key)


def create_app(
    model_path: str | Path | None = None,
    model_loader: Callable[[str | Path], LoadedOnnxModel] = load_onnx_model,
    predictor: Callable[[LoadedOnnxModel, bytes], dict[str, Any]] | None = None,
    max_upload_bytes: int = MAX_UPLOAD_BYTES,
    max_image_pixels: int = MAX_IMAGE_PIXELS,
    api_key: str | None = None,
) -> FastAPI:
    """Create the FastAPI app; ONNX model is loaded once during lifespan startup."""

    active_predictor: Callable[[LoadedOnnxModel, bytes], dict[str, Any]] = predictor or (
        lambda loaded, raw_bytes: predict_onnx_image(loaded, raw_bytes, max_pixels=max_image_pixels)
    )

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        onnx_path = model_path or os.environ.get("FOOD_VISION_ONNX_PATH", "").strip() or DEFAULT_ONNX_PATH
        app_instance.state.model = None
        app_instance.state.load_error = None
        app_instance.state.api_key = (
            api_key if api_key is not None else os.environ.get("FOOD_VISION_API_KEY", "").strip()
        )

        try:
            app_instance.state.model = model_loader(onnx_path)
        except Exception as exc:
            app_instance.state.load_error = str(exc)

        yield

    application = FastAPI(
        title="FoodLoop Food Vision V3 Service (ONNX CPU)",
        version="0.3.0-onnx",
        lifespan=lifespan,
    )

    @application.get("/health")
    def health() -> JSONResponse:
        loaded: LoadedOnnxModel | None = getattr(application.state, "model", None)
        if loaded is None:
            return JSONResponse(
                status_code=503,
                content={
                    "status": "unavailable",
                    "model_loaded": False,
                    "error": getattr(application.state, "load_error", "ONNX model not loaded."),
                },
            )
        return JSONResponse(
            status_code=200,
            content={
                "status": "ok",
                "model_loaded": True,
                "runtime": "onnxruntime-cpu",
                "providers": list(loaded.providers),
                "model_name": loaded.model_name,
                "model_version": loaded.model_version,
                "dataset_version": loaded.dataset_version,
                "auth_required": bool(getattr(application.state, "api_key", "")),
            },
        )

    @application.post("/predict")
    async def predict(
        image: UploadFile = File(...),
        authorization: str | None = Header(default=None),
    ) -> JSONResponse:
        if not _authorized(authorization, getattr(application.state, "api_key", "")):
            return _unauthorized()

        loaded: LoadedOnnxModel | None = getattr(application.state, "model", None)
        if loaded is None:
            return JSONResponse(
                status_code=503,
                content={
                    "ok": False,
                    "error": "model_unavailable",
                    "message": getattr(application.state, "load_error", "ONNX model is not loaded."),
                },
            )

        raw_bytes = await image.read(max_upload_bytes + 1)
        if len(raw_bytes) > max_upload_bytes:
            return JSONResponse(
                status_code=413,
                content={
                    "ok": False,
                    "error": "image_too_large",
                    "message": f"Image exceeds maximum allowed size of {max_upload_bytes} bytes.",
                },
            )

        start = time.perf_counter()
        try:
            result = active_predictor(loaded, raw_bytes)
        except ImageDimensionsTooLargeError as exc:
            return JSONResponse(
                status_code=413,
                content={"ok": False, "error": "image_too_large", "message": str(exc)},
            )
        except InvalidImageError as exc:
            return JSONResponse(
                status_code=400,
                content={"ok": False, "error": "invalid_image", "message": str(exc)},
            )
        except OnnxInferenceError as exc:
            return JSONResponse(
                status_code=502,
                content={"ok": False, "error": "inference_failed", "message": str(exc)},
            )
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 2)

        return JSONResponse(
            status_code=200,
            content={
                "ok": True,
                "inference_time_ms": elapsed_ms,
                **result,
            },
        )

    return application


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=resolve_port())

