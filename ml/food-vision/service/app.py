"""Minimal FastAPI inference service for FoodLoop Food Vision V3 (ONNX Runtime CPU)."""

from __future__ import annotations

import os
import sys
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Callable

from fastapi import FastAPI, File, UploadFile
from fastapi.responses import JSONResponse

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
SRC_DIR = PACKAGE_ROOT / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from food_vision.onnx_inference import (
    InvalidImageError,
    LoadedOnnxModel,
    OnnxInferenceError,
    load_onnx_model,
    predict_onnx_image,
)

MAX_UPLOAD_BYTES = 4 * 1024 * 1024  # 4 MB, matching FoodLoop Food Check


def create_app(
    model_path: str | Path | None = None,
    model_loader: Callable[[str | Path], LoadedOnnxModel] = load_onnx_model,
    predictor: Callable[[LoadedOnnxModel, bytes], dict[str, Any]] = predict_onnx_image,
    max_upload_bytes: int = MAX_UPLOAD_BYTES,
) -> FastAPI:
    """Create the FastAPI app; ONNX model is loaded once during lifespan startup."""

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        onnx_path = model_path or os.environ.get("FOOD_VISION_ONNX_PATH", "").strip()
        app_instance.state.model = None
        app_instance.state.load_error = None

        if not onnx_path:
            app_instance.state.load_error = "FOOD_VISION_ONNX_PATH is not configured."
        else:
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
            },
        )

    @application.post("/predict")
    async def predict(image: UploadFile = File(...)) -> JSONResponse:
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
            result = predictor(loaded, raw_bytes)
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

