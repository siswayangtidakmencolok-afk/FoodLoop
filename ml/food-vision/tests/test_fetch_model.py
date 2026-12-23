"""Tests for the build-time ONNX model fetcher (no network access required)."""

import hashlib
import sys
from pathlib import Path

import pytest

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT))

from service import fetch_model


def test_default_hash_matches_audited_v3_model():
    assert fetch_model.DEFAULT_SHA256 == (
        "48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729"
    )
    assert len(fetch_model.DEFAULT_SHA256) == 64


def test_sha256_of_matches_hashlib(tmp_path: Path):
    target = tmp_path / "blob.bin"
    payload = b"foodloop" * 1000
    target.write_bytes(payload)
    assert fetch_model.sha256_of(target) == hashlib.sha256(payload).hexdigest()


def test_existing_verified_model_short_circuits(tmp_path: Path, monkeypatch):
    target = tmp_path / "model.onnx"
    target.write_bytes(b"weights")
    expected = hashlib.sha256(b"weights").hexdigest()

    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", expected)
    monkeypatch.delenv("FOOD_VISION_MODEL_URL", raising=False)

    assert fetch_model.main() == 0


def test_missing_url_fails_without_touching_disk(tmp_path: Path, monkeypatch):
    target = tmp_path / "model.onnx"
    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.delenv("FOOD_VISION_MODEL_URL", raising=False)

    assert fetch_model.main() == 1
    assert not target.exists()


def test_hash_mismatch_after_download_is_rejected(tmp_path: Path, monkeypatch):
    target = tmp_path / "model.onnx"
    source = tmp_path / "source.bin"
    source.write_bytes(b"tampered")

    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", "0" * 64)
    monkeypatch.setenv("FOOD_VISION_MODEL_URL", source.as_uri())

    assert fetch_model.main() == 1
    assert not target.exists()
    assert not target.with_suffix(".onnx.part").exists()


def test_successful_download_writes_verified_file(tmp_path: Path, monkeypatch):
    target = tmp_path / "nested" / "model.onnx"
    source = tmp_path / "source.bin"
    payload = b"onnx-graph-bytes"
    source.write_bytes(payload)

    monkeypatch.setenv("FOOD_VISION_ONNX_PATH", str(target))
    monkeypatch.setenv("FOOD_VISION_MODEL_SHA256", hashlib.sha256(payload).hexdigest())
    monkeypatch.setenv("FOOD_VISION_MODEL_URL", source.as_uri())

    assert fetch_model.main() == 0
    assert target.read_bytes() == payload
