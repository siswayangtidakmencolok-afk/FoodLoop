"""Tests for label extraction, conflict quarantine, and empty dataset reporting."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.labels import analyze_labels
from food_vision.reports import write_audit_report_md


def test_label_normalization_and_conflicts():
    fresh = analyze_labels("Fresh/apple_01.jpg")
    assert fresh.normalized_label == "fresh"
    assert fresh.is_quarantined is False

    semi = analyze_labels("Banana/Semi-Fresh/b_02.png")
    assert semi.normalized_label == "semi_fresh"
    assert semi.is_quarantined is False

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
