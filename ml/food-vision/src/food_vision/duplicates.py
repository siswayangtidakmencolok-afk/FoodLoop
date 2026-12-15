"""Duplicate detection: SHA-256, normalized decoded pixel hash, and perceptual hash (pHash)."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
import numpy as np
from PIL import Image


@dataclass(frozen=True)
class ImageHashes:
    relative_path: str
    sha256: str
    pixel_hash: str
    phash: str


@dataclass(frozen=True)
class DuplicateRecord:
    original_candidate: str
    duplicate_candidate: str
    method: str  # "sha256" | "pixel_hash" | "phash"
    hamming_distance: int | None
    review_status: str  # "exact_duplicate" | "pixel_identical" | "needs_human_review"


def compute_sha256(file_path: Path, chunk_size: int = 65536) -> str:
    """Compute SHA-256 hex digest streamingly."""
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        while chunk := f.read(chunk_size):
            h.update(chunk)
    return h.hexdigest()


def _dct_1d(x: np.ndarray) -> np.ndarray:
    """Type-II 1D DCT along the last axis using numpy."""
    n = x.shape[-1]
    k = np.arange(n)[:, None]
    i = np.arange(n)[None, :]
    cos_mat = np.cos(np.pi * (2 * i + 1) * k / (2 * n))
    return x @ cos_mat.T


def compute_phash(img: Image.Image, hash_size: int = 8) -> str:
    """Compute perceptual hash (pHash) of an image as a hex string."""
    highfreq_factor = 4
    img_size = hash_size * highfreq_factor
    gray = img.convert("L").resize((img_size, img_size), Image.Resampling.LANCZOS)
    pixels = np.asarray(gray, dtype=np.float32)
    dct = _dct_1d(_dct_1d(pixels).T).T
    dct_low = dct[:hash_size, :hash_size]
    # Exclude DC component (0, 0) when computing median
    flat = dct_low.flatten()
    med = float(np.median(flat[1:])) if flat.size > 1 else float(np.median(flat))
    bits = (dct_low > med).flatten()
    bit_str = "".join("1" if b else "0" for b in bits)
    return f"{int(bit_str, 2):0{(hash_size * hash_size) // 4}x}"


def hamming_distance_hex(h1: str, h2: str) -> int:
    """Compute Hamming distance between two equal-length hex pHashes."""
    return (int(h1, 16) ^ int(h2, 16)).bit_count()


def compute_image_hashes(file_path: Path, relative_path: str | None = None, phash_size: int = 8) -> ImageHashes:
    """Compute SHA-256, normalized RGB pixel hash, and pHash for a single valid image."""
    rel = relative_path or file_path.name
    sha = compute_sha256(file_path)
    with Image.open(file_path) as img:
        rgb = img.convert("RGB")
        w, h = rgb.size
        ph = hashlib.sha256()
        ph.update(f"{w}x{h}:".encode("ascii"))
        ph.update(rgb.tobytes())
        pixel_hash = ph.hexdigest()
        phash = compute_phash(rgb, hash_size=phash_size)
    return ImageHashes(relative_path=rel, sha256=sha, pixel_hash=pixel_hash, phash=phash)


def find_duplicates(
    hashes: list[ImageHashes],
    phash_threshold: int = 6,
    enable_near_duplicate: bool = True,
) -> list[DuplicateRecord]:
    """Identify exact, pixel-identical, and near-duplicate candidates without deleting files."""
    records: list[DuplicateRecord] = []
    seen_sha: dict[str, str] = {}
    seen_pixel: dict[str, str] = {}
    exact_pairs: set[tuple[str, str]] = set()

    for item in hashes:
        if item.sha256 in seen_sha:
            orig = seen_sha[item.sha256]
            records.append(DuplicateRecord(orig, item.relative_path, "sha256", 0, "exact_duplicate"))
            exact_pairs.add((orig, item.relative_path))
        else:
            seen_sha[item.sha256] = item.relative_path

        if item.pixel_hash in seen_pixel:
            orig = seen_pixel[item.pixel_hash]
            if (orig, item.relative_path) not in exact_pairs:
                records.append(DuplicateRecord(orig, item.relative_path, "pixel_hash", 0, "pixel_identical"))
                exact_pairs.add((orig, item.relative_path))
        else:
            seen_pixel[item.pixel_hash] = item.relative_path

    if enable_near_duplicate:
        n = len(hashes)
        for i in range(n):
            for j in range(i + 1, n):
                a, b = hashes[i], hashes[j]
                if (a.relative_path, b.relative_path) in exact_pairs:
                    continue
                dist = hamming_distance_hex(a.phash, b.phash)
                if dist <= phash_threshold:
                    records.append(DuplicateRecord(a.relative_path, b.relative_path, "phash", dist, "needs_human_review"))

    return records
