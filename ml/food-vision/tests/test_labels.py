"""Tests for label extraction, conflict quarantine, and empty dataset reporting."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.labels import analyze_labels, extract_authoritative_folder_label
from food_vision.reports import write_audit_report_md


def test_label_normalization_and_conflicts():
    fresh = analyze_labels("Fresh/apple_01.jpg")
    assert fresh.normalized_label == "fresh"
    assert fresh.is_quarantined is False

    for semi_path in [
        "Banana/Semi-Fresh/b_02.png",
        "Semi Fresh Bittermelon ( 3-5)/img_1.jpg",
        "Semi fresh Orange(9-20)/img_2.jpg",
        "Semi_Fresh eggplant(4-8)/img_3.jpg",
    ]:
        semi = analyze_labels(semi_path)
        assert semi.normalized_label == "semi_fresh", f"Failed for {semi_path}"
        assert semi.is_quarantined is False


def test_authoritative_folder_label():
    assert extract_authoritative_folder_label("Fresh Banana(1-4)/a.jpg") == ("Fresh Banana(1-4)", "fresh")
    assert extract_authoritative_folder_label("Semi Fresh Papaya(4-7)/a.jpg") == ("Semi Fresh Papaya(4-7)", "semi_fresh")
    assert extract_authoritative_folder_label("Semi fresh banana(4-7)/a.jpg") == ("Semi fresh banana(4-7)", "semi_fresh")
    assert extract_authoritative_folder_label("Semi_Fresh eggplant(4-8)/a.jpg") == ("Semi_Fresh eggplant(4-8)", "semi_fresh")
    assert extract_authoritative_folder_label("Rotten Tomato(24-35)/a.jpg") == ("Rotten Tomato(24-35)", "rotten")
    assert extract_authoritative_folder_label("UnknownFolder/a.jpg") == ("UnknownFolder", "unknown")

    rotten = analyze_labels("tomato/rotten_aug_01.jpg")
    assert rotten.normalized_label == "rotten"
    assert rotten.augmentation_hint is True

    missing = analyze_labels("unlabeled/img_001.jpg")
    assert missing.normalized_label == "unknown"
    assert missing.is_quarantined is True
    assert missing.quarantine_reason == "missing_label"

    conflict = analyze_labels("fresh/rotten_apple.jpg")
    assert conflict.normalized_label == "conflicting"
    assert conflict.is_quarantined is True


def test_empty_dataset_report(tmp_path: Path):
    report = tmp_path / "dataset-audit.md"
    write_audit_report_md("empty_dir", [], [], report)
    text = report.read_text(encoding="utf-8")
    assert "0 files found" in text
