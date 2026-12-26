"""Download the Food Vision V3 ONNX model at build time and verify its SHA-256.

The 6.09 MB ONNX graph is deliberately **not** committed: ``.gitignore`` excludes
``*.onnx`` and ``ml/food-vision/artifacts/``. Render Free and Vercel both lack a
persistent filesystem, so the model must be fetched during the build step (or, on
Vercel, into the writable temp directory - see ``main.py``) and written to a path the
service reads via ``FOOD_VISION_ONNX_PATH``.

Usage (build command):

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


def download_verified(
    url: str,
    dest: Path,
    expected_sha256: str = DEFAULT_SHA256,
    timeout: float = 120,
) -> Path:
    """Download ``url`` to ``dest``, deleting it unless the SHA-256 matches.

    Shared by the build step (``main``) and the Vercel runtime, which downloads the
    model into ``/tmp`` on cold start because a deployment bundle is read-only.

    Raises:
        OSError: the download itself failed (network, DNS, HTTP status).
        ValueError: the downloaded bytes did not match ``expected_sha256``.
    """
    expected = expected_sha256.strip().lower()
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")

    try:
        with urllib.request.urlopen(url, timeout=timeout) as response, tmp.open("wb") as out:
            while True:
                chunk = response.read(CHUNK_SIZE)
                if not chunk:
                    break
                out.write(chunk)
    except Exception as exc:
        tmp.unlink(missing_ok=True)
        raise OSError(f"Download failed: {exc}") from exc

    actual = sha256_of(tmp)
    if actual != expected:
        tmp.unlink(missing_ok=True)
        raise ValueError(f"SHA-256 mismatch: expected {expected}, got {actual}")

    tmp.replace(dest)
    return dest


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

    print(f"Downloading model to {dest} ...")
    try:
        download_verified(url, dest, expected_sha256=expected)
    except (OSError, ValueError) as exc:
        print(exc, file=sys.stderr)
        return 1

    print(f"Model verified and written: {dest} ({dest.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
