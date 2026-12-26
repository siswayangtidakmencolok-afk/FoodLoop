"""Tests for SHA-256, decoded-pixel, and perceptual hash duplicate detection."""

import sys
from pathlib import Path
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))
sys.path.insert(0, str(PACKAGE_ROOT / "scripts"))

import food_vision.duplicates as duplicates_mod
from food_vision.duplicates import compute_image_hashes, find_duplicates
from generate_manifest import load_audit_config, run_manifest


def test_exact_pixel_and_near_duplicates(tmp_path: Path):
    img = Image.new("RGB", (64, 64), color=(10, 120, 200))
    p1 = tmp_path / "orig.png"
    p2 = tmp_path / "exact_copy.png"
    p3 = tmp_path / "lossless_webp.webp"

    img.save(p1, format="PNG")
    p2.write_bytes(p1.read_bytes())
    img.save(p3, format="WEBP", lossless=True)

    # Near-duplicate: slightly modified brightness
    img_near = Image.new("RGB", (64, 64), color=(12, 122, 202))
    p4 = tmp_path / "near.png"
    img_near.save(p4, format="PNG")

    hashes = [
        compute_image_hashes(p1, "orig.png"),
        compute_image_hashes(p2, "exact_copy.png"),
        compute_image_hashes(p3, "lossless_webp.webp"),
        compute_image_hashes(p4, "near.png"),
    ]
    dups = find_duplicates(hashes, phash_threshold=6, enable_near_duplicate=True)

    methods = {(d.duplicate_candidate, d.method) for d in dups}
    assert ("exact_copy.png", "sha256") in methods
    assert ("lossless_webp.webp", "pixel_hash") in methods
    assert any(d.method == "phash" and d.review_status == "needs_human_review" for d in dups)
    # Ensure no files were deleted
    assert all(p.exists() for p in [p1, p2, p3, p4])


def test_disabled_near_duplicate_skips_pairwise_phash(tmp_path: Path, monkeypatch):
    img = Image.new("RGB", (64, 64), color=(10, 120, 200))
    p1 = tmp_path / "orig.png"
    p2 = tmp_path / "exact_copy.png"
    p3 = tmp_path / "lossless_webp.webp"
    p4 = tmp_path / "near.png"

    img.save(p1, format="PNG")
    p2.write_bytes(p1.read_bytes())
    img.save(p3, format="WEBP", lossless=True)
    Image.new("RGB", (64, 64), color=(12, 122, 202)).save(p4, format="PNG")

    hashes = [
        compute_image_hashes(p1, "orig.png"),
        compute_image_hashes(p2, "exact_copy.png"),
        compute_image_hashes(p3, "lossless_webp.webp"),
        compute_image_hashes(p4, "near.png"),
    ]

    def fail_if_called(_h1: str, _h2: str) -> int:
        raise AssertionError("Pairwise pHash comparison must not run when disabled")

    monkeypatch.setattr(duplicates_mod, "hamming_distance_hex", fail_if_called)

    dups = find_duplicates(hashes, phash_threshold=6, enable_near_duplicate=False)
    methods = {(d.duplicate_candidate, d.method) for d in dups}
    assert ("exact_copy.png", "sha256") in methods
    assert ("lossless_webp.webp", "pixel_hash") in methods
    assert not any(d.method == "phash" for d in dups)


def test_audit_config_and_run_manifest_respect_disabled_near_duplicate(tmp_path: Path, monkeypatch):
    cfg = load_audit_config()
    assert cfg["duplicate_detection"]["enable_near_duplicate_check"] is False

    dataset_dir = tmp_path / "dataset" / "Fresh"
    dataset_dir.mkdir(parents=True)
    out_dir = tmp_path / "outputs"

    img = Image.new("RGB", (32, 32), color=(50, 150, 50))
    p1 = dataset_dir / "a.png"
    p2 = dataset_dir / "b.png"
    img.save(p1, format="PNG")
    p2.write_bytes(p1.read_bytes())

    def fail_if_called(_h1: str, _h2: str) -> int:
        raise AssertionError("Pairwise pHash comparison must not run during default manifest generation")

    monkeypatch.setattr(duplicates_mod, "hamming_distance_hex", fail_if_called)

    records, dups = run_manifest(tmp_path / "dataset", out_dir)
    assert len(records) == 2
    assert any(d.method == "sha256" for d in dups)
    assert not any(d.method == "phash" for d in dups)
    assert (out_dir / "manifests" / "dataset-inventory.csv").exists()
    assert (out_dir / "manifests" / "quarantine.csv").exists()
    assert not (tmp_path / "dataset" / "manifests").exists()
    assert p1.exists() and p2.exists()
