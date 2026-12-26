"""Tests for independent split verification and indexed pHash screening."""

import csv
import sys
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.validation_gate import screen_near_duplicates_indexed, verify_splits


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, str]]) -> None:
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)


def test_verify_splits_detects_clean_and_missing(tmp_path: Path):
    ds_root = tmp_path / "raw"
    (ds_root / "Fresh Apple").mkdir(parents=True)
    (ds_root / "Fresh Apple" / "a.jpg").write_bytes(b"img")
    (ds_root / "Rotten Apple").mkdir(parents=True)
    (ds_root / "Rotten Apple" / "b.jpg").write_bytes(b"img")
    (ds_root / "Semi Fresh Apple").mkdir(parents=True)
    (ds_root / "Semi Fresh Apple" / "c.jpg").write_bytes(b"img")

    prep = tmp_path / "prepared"
    prep.mkdir()
    fields = [
        "relative_path", "folder_name", "normalized_label", "sha256",
        "is_valid", "source_group_id", "lineage_evidence", "split_eligible", "quarantine_reason",
    ]
    r_a = {"relative_path": "Fresh Apple/a.jpg", "folder_name": "Fresh Apple", "normalized_label": "fresh", "sha256": "s1", "is_valid": "True", "source_group_id": "g1", "lineage_evidence": "singleton", "split_eligible": "True", "quarantine_reason": ""}
    r_b = {"relative_path": "Rotten Apple/b.jpg", "folder_name": "Rotten Apple", "normalized_label": "rotten", "sha256": "s2", "is_valid": "True", "source_group_id": "g2", "lineage_evidence": "singleton", "split_eligible": "True", "quarantine_reason": ""}
    r_c = {"relative_path": "Semi Fresh Apple/c.jpg", "folder_name": "Semi Fresh Apple", "normalized_label": "semi_fresh", "sha256": "s3", "is_valid": "True", "source_group_id": "g3", "lineage_evidence": "singleton", "split_eligible": "True", "quarantine_reason": ""}

    _write_csv(prep / "corrected-label-manifest.csv", fields, [r_a, r_b, r_c])
    _write_csv(prep / "train.csv", fields, [r_a])
    _write_csv(prep / "val.csv", fields, [r_b])
    _write_csv(prep / "test.csv", fields, [r_c])

    res = verify_splits(prep, ds_root)
    assert res["reconciles_eligible"] is True
    assert res["missing_paths_count"] == 0
    assert res["invalid_labels_count"] == 0
    assert res["quarantined_in_splits_count"] == 0
    assert res["group_overlap_count"] == 0
    assert res["sha_overlap_count"] == 0


def test_indexed_phash_screening_finds_cross_split_candidates():
    items = [
        {"relative_path": "a.jpg", "split": "train", "source_group_id": "g1", "normalized_label": "fresh", "phash": "0000000000000000"},
        {"relative_path": "b.jpg", "split": "val", "source_group_id": "g2", "normalized_label": "fresh", "phash": "0000000000000003"},  # hamming=2
        {"relative_path": "c.jpg", "split": "test", "source_group_id": "g3", "normalized_label": "rotten", "phash": "ffffffffffffffff"},  # hamming=64
    ]
    cands = screen_near_duplicates_indexed(items, hamming_threshold=6)
    assert len(cands) == 1
    assert cands[0].path_a == "a.jpg"
    assert cands[0].path_b == "b.jpg"
    assert cands[0].hamming_distance == 2
    assert cands[0].cross_split is True
    assert cands[0].review_status == "near_duplicate_candidate"
