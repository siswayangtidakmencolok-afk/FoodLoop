"""Tests for source grouping, duplicate quarantine, and leakage-free splitting."""

import sys
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.grouping import build_source_groups
from food_vision.splitting import split_dataset_by_group


def _row(rel: str, sha: str, is_valid: str = "True") -> dict[str, str]:
    return {"relative_path": rel, "sha256": sha, "is_valid": is_valid}


def test_grouping_and_quarantine():
    rows = [
        _row("Fresh Banana(1-4)/orig.jpg", "sha_orig"),
        _row("Fresh Banana(1-4)/aug_0_orig.jpg", "sha_aug0"),
        _row("Fresh Banana(1-4)/aug_1_orig.jpg", "sha_aug1"),
        # Same-label exact duplicate
        _row("Fresh Banana(1-4)/copy.jpg", "sha_orig"),
        # Cross-label exact duplicate -> both must be quarantined
        _row("Fresh Orange(1-9)/wa0.jpg", "sha_cross"),
        _row("Semi fresh Orange(9-20)/wa0.jpg", "sha_cross"),
    ]
    recs = build_source_groups(rows)
    by_path = {r.relative_path: r for r in recs}

    # aug family shares same group_id and is split_eligible
    g_orig = by_path["Fresh Banana(1-4)/orig.jpg"].source_group_id
    assert by_path["Fresh Banana(1-4)/aug_0_orig.jpg"].source_group_id == g_orig
    assert by_path["Fresh Banana(1-4)/aug_1_orig.jpg"].source_group_id == g_orig
    assert by_path["Fresh Banana(1-4)/orig.jpg"].lineage_evidence == "confirmed_aug_family"

    # redundant exact duplicate quarantined (exactly one canonical kept)
    dup_pair = [by_path["Fresh Banana(1-4)/orig.jpg"], by_path["Fresh Banana(1-4)/copy.jpg"]]
    assert sum(1 for r in dup_pair if r.split_eligible) == 1
    assert sum(1 for r in dup_pair if r.quarantine_reason == "redundant_sha256_duplicate") == 1

    # cross-label exact duplicates both quarantined
    assert by_path["Fresh Orange(1-9)/wa0.jpg"].split_eligible is False
    assert by_path["Semi fresh Orange(9-20)/wa0.jpg"].split_eligible is False
    assert by_path["Fresh Orange(1-9)/wa0.jpg"].quarantine_reason == "cross_label_sha256_duplicate"


def test_group_aware_split_prevents_leakage():
    rows = []
    for cls_folder in ["Fresh Apple(1-3)", "Semi Fresh Apple(4-6)", "Rotten Apple(7-10)"]:
        for i in range(10):
            rows.append(_row(f"{cls_folder}/img_{i}.jpg", f"sha_{cls_folder}_{i}"))
            rows.append(_row(f"{cls_folder}/aug_0_img_{i}.jpg", f"sha_{cls_folder}_aug_{i}"))

    recs = build_source_groups(rows)
    res = split_dataset_by_group(recs, seed=42)
    assert all(res.leakage_checks.values())
    assert len(res.train) + len(res.val) + len(res.test) == len(recs)
    # Deterministic
    res2 = split_dataset_by_group(recs, seed=42)
    assert [r.relative_path for r in res.train] == [r.relative_path for r in res2.train]
