"""Tests for SHA-256, decoded-pixel, and perceptual hash duplicate detection."""

import sys
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.duplicates import compute_image_hashes, find_duplicates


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
