"""Download the Food Vision V3 ONNX model at build time and verify its SHA-256.

The 6.09 MB ONNX graph is deliberately **not** committed: ``.gitignore`` excludes
``*.onnx`` and ``ml/food-vision/artifacts/``. Render Free has no shell access and an
ephemeral filesystem, so the model must be fetched during the build step and written
to a path the service reads via ``FOOD_VISION_ONNX_PATH``.

Usage (Render build command):

    python service/fetch_model.py

Environment:
    FOOD_VISION_MODEL_URL   Required. HTTPS URL of the ONNX file.
    FOOD_VISION_ONNX_PATH   Optional. Destination path (default: artifacts/foodloop_model_v3.onnx).
    FOOD_VISION_MODEL_SHA256
                            Optional. Expected hex digest; defaults to the audited V3 hash.

Exit codes: 0 success (or already present with a matching hash), 1 failure.
"""

from __future__ import annotations

import hashlib
import os
import sys
import urllib.request
from pathlib import Path

DEFAULT_SHA256 = "48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729"
DEFAULT_DEST = Path(__file__).resolve().parents[1] / "artifacts" / "foodloop_model_v3.onnx"
CHUNK_SIZE = 1024 * 1024


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK_SIZE), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> int:
    url = os.environ.get("FOOD_VISION_MODEL_URL", "").strip()
    expected = os.environ.get("FOOD_VISION_MODEL_SHA256", DEFAULT_SHA256).strip().lower()
    dest = Path(os.environ.get("FOOD_VISION_ONNX_PATH", "").strip() or DEFAULT_DEST)

    if dest.is_file():
        actual = sha256_of(dest)
        if actual == expected:
            print(f"Model already present and verified: {dest}")
            return 0
        print(f"Existing model hash mismatch ({actual}); re-downloading.")

    if not url:
        print(
            "FOOD_VISION_MODEL_URL is not set. Provide an HTTPS URL for the ONNX model "
            "or mount the file and point FOOD_VISION_ONNX_PATH at it.",
            file=sys.stderr,
        )
        return 1

    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")

    print(f"Downloading model to {dest} ...")
    try:
        with urllib.request.urlopen(url, timeout=120) as response, tmp.open("wb") as out:
            while True:
                chunk = response.read(CHUNK_SIZE)
                if not chunk:
                    break
                out.write(chunk)
    except Exception as exc:  # noqa: BLE001 - build step must fail loudly with context
        tmp.unlink(missing_ok=True)
        print(f"Download failed: {exc}", file=sys.stderr)
        return 1

    actual = sha256_of(tmp)
    if actual != expected:
        tmp.unlink(missing_ok=True)
        print(f"SHA-256 mismatch: expected {expected}, got {actual}", file=sys.stderr)
        return 1

    tmp.replace(dest)
    print(f"Model verified and written: {dest} ({dest.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
