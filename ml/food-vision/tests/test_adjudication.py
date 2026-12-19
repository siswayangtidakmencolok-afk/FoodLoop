"""Tests for near-duplicate adjudication, contact sheets, and confirmed group merging."""

import sys
from pathlib import Path
from PIL import Image

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.adjudication import (
    build_contact_sheet,
    classify_candidate_pair,
    merge_confirmed_groups,
    screen_aug_family_vs_singletons,
)
from food_vision.grouping import PreparedRecord


def _cand(pa: str, pb: str, dist: int, sa: str = "train", sb: str = "val") -> dict[str, str]:
    return {
        "path_a": pa, "split_a": sa, "group_a": "ga", "label_a": "fresh", "phash_a": "0000000000000000",
        "path_b": pb, "split_b": sb, "group_b": "gb", "label_b": "fresh", "phash_b": "0000000000000003",
        "hamming_distance": str(dist),
    }


def test_classify_candidate_pair():
    same_sess = classify_candidate_pair(
        _cand("Fresh Tomato(1-10)/IMG_20251119_202106.jpg", "Fresh Tomato(1-10)/IMG_20251119_202136.jpg", 2)
    )
    assert same_sess.adjudication == "confirmed_same_session"
    assert same_sess.time_diff_seconds == 30

    diff_folder = classify_candidate_pair(
        _cand("Fresh Tomato(1-10)/a.jpg", "Rotten Banana(7-13)/b.jpg", 4)
    )
    assert diff_folder.adjudication == "likely_false_positive"

    uncertain = classify_candidate_pair(
        _cand("Fresh Tomato(1-10)/IMG_20251119_201943.jpg", "Fresh Tomato(1-10)/IMG_20251120_203739.jpg", 2)
    )
    assert uncertain.adjudication == "uncertain_candidate"


def test_merge_confirmed_groups_and_contact_sheet(tmp_path: Path):
    ds = tmp_path / "ds" / "Fresh Tomato(1-10)"
    ds.mkdir(parents=True)
    Image.new("RGB", (32, 32), (200, 40, 40)).save(ds / "a.jpg")
    Image.new("RGB", (32, 32), (202, 42, 42)).save(ds / "b.jpg")

    pair = classify_candidate_pair(_cand("Fresh Tomato(1-10)/a.jpg", "Fresh Tomato(1-10)/b.jpg", 2))
    sheet = tmp_path / "sheet.png"
    build_contact_sheet([pair], tmp_path / "ds", sheet)
    assert sheet.exists()

    recs = [
        PreparedRecord("Fresh Tomato(1-10)/a.jpg", "Fresh Tomato(1-10)", "fresh", "s1", True, "g1", "singleton_unverified_near_dup", True, ""),
        PreparedRecord("Fresh Tomato(1-10)/b.jpg", "Fresh Tomato(1-10)", "fresh", "s2", True, "g2", "singleton_unverified_near_dup", True, ""),
    ]
    merged = merge_confirmed_groups(recs, [("Fresh Tomato(1-10)/a.jpg", "Fresh Tomato(1-10)/b.jpg")])
    assert merged[0].source_group_id == merged[1].source_group_id
    assert merged[0].lineage_evidence == "confirmed_session_merge"


def test_screen_aug_family_vs_singletons():
    eligible = [
        {"relative_path": "F/orig.jpg", "split": "train", "source_group_id": "g1", "lineage_evidence": "confirmed_aug_family"},
        {"relative_path": "F/sing.jpg", "split": "val", "source_group_id": "g2", "lineage_evidence": "singleton_unverified_near_dup"},
    ]
    phashes = {"F/orig.jpg": "0000000000000000", "F/sing.jpg": "0000000000000003"}
    res = screen_aug_family_vs_singletons(eligible, phashes, hamming_threshold=4)
    assert len(res) == 1
    assert res[0]["hamming_distance"] == "2"
