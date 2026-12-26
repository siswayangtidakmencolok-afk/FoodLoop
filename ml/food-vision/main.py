"""Vercel Python Runtime entrypoint for the FoodLoop Food Vision V3 service.

Vercel loads a top-level ``app`` variable from ``app.py``, ``index.py``, ``server.py``,
``main.py``, ``wsgi.py``, or ``asgi.py``. This project deploys as its own Vercel project
with Root Directory ``ml/food-vision``, so this module is the entrypoint and the real
FastAPI application (``service/app.py``) stays the single source of truth.

Two Vercel-specific constraints shape this file:

1. **Read-only bundle.** Nothing may be written next to the source, so the 6.09 MB ONNX
   graph is written to the writable temp directory (``/tmp``, 500 MB per instance) unless
   the build step already placed a hash-verified copy under ``artifacts/``.
2. **No long-lived process.** ``service/app.py`` builds its own Uvicorn server for Render,
   which the Python runtime does not need; Vercel imports ``app`` and loads the ONNX
   session from the FastAPI lifespan event instead.

``pyproject.toml`` runs ``python main.py --fetch-model`` as the Build Command so the model
is downloaded and hash-verified during the build. The runtime path below still re-verifies
the file and can download it, which keeps the service working if build output is not part
of the deployment bundle.

Import layout matters here. Vercel performs two separate steps - the Build Command in the
build image, then a bundling/import step for the function - and only ``fetch_model``
(standard library) is needed by the former. FastAPI and onnxruntime are therefore imported
inside ``_create_runtime_app()`` so a build-time provisioning failure is reported as a
model download error instead of being masked by a runtime import error.
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

ENTRYPOINT_DIR = Path(__file__).resolve().parent

# Vercel imports this module by path, so do not rely on the current working directory
# being the project root. ``service/app.py`` resolves ``src/`` itself, but the project
# root must be importable first for ``service.*``.
for _candidate in (str(ENTRYPOINT_DIR), str(ENTRYPOINT_DIR / "src")):
    if _candidate not in sys.path:
        sys.path.insert(0, _candidate)

from service import fetch_model  # noqa: E402

MODEL_FILENAME = "foodloop_model_v3.onnx"
DEFAULT_MODEL_URL = (
    "https://github.com/siswayangtidakmencolok-afk/FoodLoop/releases/download/"
    "food-vision-v3-model-v1.0.0/foodloop_model_v3.onnx"
)
BUNDLED_ONNX_PATH = ENTRYPOINT_DIR / "artifacts" / MODEL_FILENAME
SCRATCH_ONNX_PATH = Path(tempfile.gettempdir()) / MODEL_FILENAME


def model_url() -> str:
    """Return the model download URL, defaulting to the published GitHub Release asset."""
    return os.environ.get("FOOD_VISION_MODEL_URL", "").strip() or DEFAULT_MODEL_URL


def model_sha256() -> str:
    """Return the expected SHA-256, defaulting to the audited V3 digest."""
    return os.environ.get("FOOD_VISION_MODEL_SHA256", "").strip().lower() or fetch_model.DEFAULT_SHA256


def resolve_onnx_path() -> Path:
    """Pick the model path: explicit env, build output, then the writable temp directory.

    ``artifacts/`` is only preferred when the build step actually produced the file;
    otherwise the deployment bundle is read-only and the download must go to ``/tmp``.
    """
    explicit = os.environ.get("FOOD_VISION_ONNX_PATH", "").strip()
    if explicit:
        return Path(explicit)
    if BUNDLED_ONNX_PATH.is_file():
        return BUNDLED_ONNX_PATH
    return SCRATCH_ONNX_PATH


def verified_or_downloaded(dest: Path) -> Path:
    """Return ``dest`` after verifying its SHA-256, downloading it when absent or corrupt."""
    expected = model_sha256()
    if dest.is_file():
        if fetch_model.sha256_of(dest) == expected:
            return dest
        # A partial or substituted graph must never reach ONNX Runtime.
        dest.unlink()
    return fetch_model.download_verified(model_url(), dest, expected_sha256=expected)


def ensure_onnx_file() -> Path:
    """Resolve and verify the model, falling back to temp storage for a read-only bundle."""
    dest = resolve_onnx_path()
    try:
        return verified_or_downloaded(dest)
    except OSError:
        if dest == SCRATCH_ONNX_PATH:
            raise
        return verified_or_downloaded(SCRATCH_ONNX_PATH)


def _load_onnx_model(path):
    """Deferred import of the inference stack (kept out of the build step's import graph)."""
    from food_vision.onnx_inference import load_onnx_model

    return load_onnx_model(path)


def load_verified_onnx_model(model_path: str | Path):
    """Lifespan model loader: verify (or fetch) the graph, then open the ONNX session."""
    return _load_onnx_model(ensure_onnx_file())


def _create_runtime_app():
    """Deferred import of FastAPI and the service factory."""
    from service.app import create_app

    return create_app(model_loader=load_verified_onnx_model)


def _build_model() -> int:
    """Build Command entry: download the release asset into ``artifacts/`` and verify it."""
    dest = Path(os.environ.get("FOOD_VISION_ONNX_PATH", "").strip() or BUNDLED_ONNX_PATH)
    try:
        provisioned = verified_or_downloaded(dest)
    except (OSError, ValueError) as exc:
        print(f"Model provisioning failed: {exc}", file=sys.stderr)
        return 1
    print(f"Model verified: {provisioned} ({provisioned.stat().st_size} bytes)")
    return 0


# Dispatched *before* the app is built: the build step only needs stdlib + fetch_model, so a
# missing FastAPI/onnxruntime wheel must not be reported as a provisioning failure.
if __name__ == "__main__":
    if "--fetch-model" in sys.argv[1:]:
        raise SystemExit(_build_model())
    print("This module is the Vercel entrypoint (app). Use --fetch-model to fetch the model.")
    raise SystemExit(0)

app = _create_runtime_app()
