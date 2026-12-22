"""Tests for the torch-free empirical class-order verification helpers."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.class_order_verification import (
    CANONICAL_ORDER,
    CHECKPOINT_OBSERVED_ORDER,
    TIE_TOLERANCE,
    CandidateOrder,
    candidate_orders,
    check_dataset_identity,
    compare_candidates,
    predict_labels,
    render_markdown,
    score_candidate,
    select_winner,
    top1_indices,
    validate_class_order,
)

# Fixture: two images per class, all predicted as index 2. Under the canonical mapping
# index 2 is `rotten`, so only the rotten images are correct. Under the checkpoint
# mapping index 2 is `semi_fresh`, so only the semi_fresh images are correct.
Y_TRUE = ["fresh", "fresh", "semi_fresh", "semi_fresh", "rotten", "rotten"]
LOGITS_INDEX_2 = [[0.0, 0.0, 5.0]] * 6


def test_canonical_order_matches_training_spec():
    assert CANONICAL_ORDER == ("fresh", "semi_fresh", "rotten")


def test_checkpoint_observed_order_is_a_permutation():
    assert CHECKPOINT_OBSERVED_ORDER == ("fresh", "rotten", "semi_fresh")
    assert sorted(CHECKPOINT_OBSERVED_ORDER) == sorted(CANONICAL_ORDER)


@pytest.mark.parametrize(
    "bad_order",
    [
        ("fresh", "semi_fresh"),
        ("fresh", "semi_fresh", "rotten", "unknown"),
        ("fresh", "semi_fresh", "semi_fresh"),
        ("fresh", "rotten", "mouldy"),
    ],
)
def test_validate_class_order_rejects_non_permutations(bad_order):
    with pytest.raises(ValueError):
        validate_class_order(bad_order)


def test_validate_class_order_accepts_both_candidates():
    assert validate_class_order(CANONICAL_ORDER) == CANONICAL_ORDER
    assert validate_class_order(CHECKPOINT_OBSERVED_ORDER) == CHECKPOINT_OBSERVED_ORDER


def test_candidate_order_dataclass_validates():
    with pytest.raises(ValueError):
        CandidateOrder(name="broken", rationale="test", class_order=("fresh", "rotten"))


def test_candidate_orders_returns_both_candidates():
    candidates = candidate_orders(CHECKPOINT_OBSERVED_ORDER)
    assert [c.name for c in candidates] == ["canonical", "checkpoint_metadata"]
    assert candidates[0].class_order == CANONICAL_ORDER
    assert candidates[1].class_order == CHECKPOINT_OBSERVED_ORDER


def test_candidate_orders_dedupes_when_orders_agree():
    candidates = candidate_orders(CANONICAL_ORDER)
    assert len(candidates) == 1
    assert candidates[0].name == "canonical"


def test_candidate_orders_rejects_invalid_checkpoint_classes():
    with pytest.raises(ValueError):
        candidate_orders(("fresh", "rotten"))


def test_top1_indices_picks_argmax():
    assert top1_indices([[0.1, 2.0, 0.3], [3.0, 0.2, 0.1], [0.0, 0.0, 1.0]]) == [1, 0, 2]


def test_top1_indices_resolves_ties_to_lowest_index():
    assert top1_indices([[1.0, 1.0, 1.0]]) == [0]
    assert top1_indices([[0.0, 2.0, 2.0]]) == [1]


def test_top1_indices_rejects_wrong_logit_width():
    with pytest.raises(ValueError):
        top1_indices([[0.1, 0.2]])


def test_predict_labels_uses_the_supplied_order():
    assert predict_labels([0, 1, 2], CANONICAL_ORDER) == ["fresh", "semi_fresh", "rotten"]
    assert predict_labels([0, 1, 2], CHECKPOINT_OBSERVED_ORDER) == ["fresh", "rotten", "semi_fresh"]


def test_predict_labels_rejects_out_of_range_index():
    with pytest.raises(ValueError):
        predict_labels([3], CANONICAL_ORDER)


def test_score_candidate_confusion_matrix_canonical():
    candidate = CandidateOrder("canonical", "test", CANONICAL_ORDER)
    scored = score_candidate(candidate, Y_TRUE, top1_indices(LOGITS_INDEX_2))
    metrics = scored["metrics"]

    # Only the rotten row is predicted correctly under the canonical mapping.
    assert metrics["confusion_matrix"] == [
        [0, 0, 2],
        [0, 0, 2],
        [0, 0, 2],
    ]
    assert metrics["accuracy"] == pytest.approx(2 / 6, abs=1e-6)
    assert metrics["per_class"]["rotten"]["recall"] == pytest.approx(1.0)
    assert metrics["per_class"]["fresh"]["recall"] == pytest.approx(0.0)


def test_score_candidate_confusion_matrix_checkpoint_order():
    candidate = CandidateOrder("checkpoint_metadata", "test", CHECKPOINT_OBSERVED_ORDER)
    scored = score_candidate(candidate, Y_TRUE, top1_indices(LOGITS_INDEX_2))
    metrics = scored["metrics"]

    # Index 2 means semi_fresh here, so only the semi_fresh row is correct.
    assert metrics["confusion_matrix"] == [
        [0, 2, 0],
        [0, 2, 0],
        [0, 2, 0],
    ]
    assert metrics["per_class"]["semi_fresh"]["recall"] == pytest.approx(1.0)


def test_score_candidate_rejects_length_mismatch():
    candidate = CandidateOrder("canonical", "test", CANONICAL_ORDER)
    with pytest.raises(ValueError):
        score_candidate(candidate, Y_TRUE, [2, 2])


def test_select_winner_prefers_higher_macro_f1():
    scored = [
        {"name": "canonical", "class_order": list(CANONICAL_ORDER), "metrics": {"macro_f1": 0.4, "accuracy": 0.4}},
        {
            "name": "checkpoint_metadata",
            "class_order": list(CHECKPOINT_OBSERVED_ORDER),
            "metrics": {"macro_f1": 0.9, "accuracy": 0.9},
        },
    ]
    selection = select_winner(scored, expected_macro_f1=0.9)
    assert selection["winner"] == "checkpoint_metadata"
    assert selection["is_tie"] is False
    assert selection["margin_macro_f1"] == pytest.approx(0.5, abs=1e-6)
    assert selection["winner_delta_vs_expected"] == pytest.approx(0.0, abs=1e-6)
    assert selection["winner_matches_canonical"] is False
    assert "REFUTED" in selection["verdict"]


def test_select_winner_reports_tie_without_recommending_a_change():
    scored = [
        {"name": "canonical", "class_order": list(CANONICAL_ORDER), "metrics": {"macro_f1": 0.5, "accuracy": 0.5}},
        {
            "name": "checkpoint_metadata",
            "class_order": list(CHECKPOINT_OBSERVED_ORDER),
            "metrics": {"macro_f1": 0.5 + TIE_TOLERANCE / 2, "accuracy": 0.5},
        },
    ]
    selection = select_winner(scored, expected_macro_f1=0.5)
    assert selection["is_tie"] is True
    assert selection["winner"] is None
    assert "INCONCLUSIVE" in selection["verdict"]


def test_select_winner_confirms_canonical_order_when_it_scores_higher():
    scored = [
        {"name": "canonical", "class_order": list(CANONICAL_ORDER), "metrics": {"macro_f1": 0.9, "accuracy": 0.9}},
        {
            "name": "checkpoint_metadata",
            "class_order": list(CHECKPOINT_OBSERVED_ORDER),
            "metrics": {"macro_f1": 0.3, "accuracy": 0.3},
        },
    ]
    selection = select_winner(scored, expected_macro_f1=0.9)
    assert selection["winner"] == "canonical"
    assert selection["winner_matches_canonical"] is True
    assert "CONFIRMED" in selection["verdict"]


def test_select_winner_requires_candidates():
    with pytest.raises(ValueError):
        select_winner([], expected_macro_f1=0.9)


def test_compare_candidates_scores_both_from_identical_logits():
    report = compare_candidates(
        y_true=Y_TRUE,
        logits_rows=LOGITS_INDEX_2,
        checkpoint_classes=CHECKPOINT_OBSERVED_ORDER,
        expected_macro_f1=0.5,
    )
    assert report["num_images"] == 6
    assert report["predicted_index_counts"] == {"0": 0, "1": 0, "2": 6}
    assert [c["name"] for c in report["candidates"]] == ["canonical", "checkpoint_metadata"]
    assert report["candidate_disagreements"] == [
        {"left": "canonical", "right": "checkpoint_metadata", "count": 6}
    ]
    assert report["selection"]["is_tie"] is True


def test_compare_candidates_rejects_length_mismatch():
    with pytest.raises(ValueError):
        compare_candidates(y_true=Y_TRUE, logits_rows=LOGITS_INDEX_2[:2])


def test_render_markdown_contains_verdict_and_both_matrices():
    report = compare_candidates(
        y_true=Y_TRUE,
        logits_rows=LOGITS_INDEX_2,
        checkpoint_classes=CHECKPOINT_OBSERVED_ORDER,
        expected_macro_f1=0.5,
    )
    report["inputs"] = {
        "checkpoint_path": "best_checkpoint.pt",
        "checkpoint_sha256": "deadbeef",
        "split": "val",
        "split_csv_path": "val.csv",
        "split_csv_sha256": "cafebabe",
        "image_root": "Processed Data",
        "num_images": 6,
    }
    report["environment"] = {
        "torch": "2.5.0",
        "torchvision": "0.20.0",
        "python": "3.10.11",
        "device": "cpu",
        "git_commit": "abc1234",
    }

    markdown = render_markdown(report)

    assert "Empirical Class-Order Verification" in markdown
    assert "deadbeef" in markdown
    assert "Confusion matrix - canonical" in markdown
    assert "Confusion matrix - checkpoint_metadata" in markdown
    assert "`canonical` vs `checkpoint_metadata`: 6 differing predictions out of 6" in markdown
    assert "INCONCLUSIVE" in markdown
    assert "Per-class - canonical" in markdown

def test_check_dataset_identity_flags_prepared_version_mismatch():
    # v3 checkpoint: train 9817 / val 1942. prepared-v2 on disk: train 9846 / val 2113.
    identity = check_dataset_identity(
        {"dataset": "AgriFreshNET prepared-v3", "train_images": 9817, "validation_images": 1942},
        {"train": 9846, "val": 2113},
    )
    assert identity["matches"] is False
    assert identity["checkpoint_dataset"] == "AgriFreshNET prepared-v3"
    assert len(identity["mismatches"]) == 2
    assert "val: checkpoint trained on 1942" in identity["mismatches"][1]


def test_check_dataset_identity_accepts_matching_sizes():
    identity = check_dataset_identity(
        {"dataset": "AgriFreshNET prepared-v3", "train_images": 9817, "validation_images": 1942},
        {"train": 9817, "val": 1942},
    )
    assert identity["matches"] is True
    assert identity["mismatches"] == []


def test_check_dataset_identity_ignores_absent_recorded_sizes():
    identity = check_dataset_identity({"dataset": None}, {"train": 10, "val": 5})
    assert identity["matches"] is True


def test_render_markdown_warns_on_dataset_mismatch():
    report = compare_candidates(
        y_true=Y_TRUE,
        logits_rows=LOGITS_INDEX_2,
        checkpoint_classes=CHECKPOINT_OBSERVED_ORDER,
        expected_macro_f1=0.5,
    )
    report["dataset_identity"] = check_dataset_identity(
        {"dataset": "AgriFreshNET prepared-v3", "train_images": 9817, "validation_images": 1942},
        {"train": 9846, "val": 2113},
    )
    markdown = render_markdown(report)
    assert "## Dataset identity" in markdown
    assert "WARNING" in markdown
    assert "val: checkpoint trained on 1942" in markdown
