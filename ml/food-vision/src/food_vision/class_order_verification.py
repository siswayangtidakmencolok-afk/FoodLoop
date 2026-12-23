"""Empirical class-order verification helpers for the frozen Food Vision V3 checkpoint.

This module is torch-free on purpose. The caller performs the single forward pass and
hands the raw logits in, so both candidate mappings are scored from *identical* logits.
That removes inference noise as an explanation for a score difference, and lets the
comparison logic be unit-tested on a CPU-only laptop without PyTorch.

Background: the trained checkpoint stores ``classes = ['fresh', 'rotten', 'semi_fresh']``
while ``training_spec.CANONICAL_LABELS`` is ``('fresh', 'semi_fresh', 'rotten')``. This
module exists to decide which order the trained head actually follows, with evidence
instead of assumption. The measured answer (see README "Phase 5C") is the checkpoint
order, which is why ``inference.V3_CLASS_ORDER`` and ``onnx_inference.V3_CLASS_ORDER``
both use ``('fresh', 'rotten', 'semi_fresh')``.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Sequence

from .training_spec import CANONICAL_LABELS, compute_metrics

# Order assumed by training_spec.CANONICAL_LABELS (dataset vocabulary order).
CANONICAL_ORDER: tuple[str, ...] = CANONICAL_LABELS

# Order observed in v3-frozen-epoch3/best_checkpoint.pt under the ``classes`` key.
CHECKPOINT_OBSERVED_ORDER: tuple[str, ...] = ("fresh", "rotten", "semi_fresh")

# best_validation_macro_f1 recorded inside the checkpoint. The correct mapping should
# reproduce roughly this value on the same validation split.
EXPECTED_VALIDATION_MACRO_F1 = 0.9063059457380639

TIE_TOLERANCE = 1e-9


def check_dataset_identity(
    checkpoint_config: dict[str, Any] | None,
    split_sizes: dict[str, int],
) -> dict[str, Any]:
    """Compare the split actually loaded against the split the checkpoint was trained on.

    The frozen checkpoint records ``dataset`` plus ``train_images``/``validation_images`` in
    its own ``config``. Scoring a different prepared version silently produces meaningless
    metrics, so the mismatch is surfaced instead of assumed away.
    """
    config = checkpoint_config if isinstance(checkpoint_config, dict) else {}
    expected = {
        "train": config.get("train_images"),
        "val": config.get("validation_images"),
    }
    mismatches: list[str] = []
    for split, expected_count in expected.items():
        actual = split_sizes.get(split)
        if expected_count is None or actual is None:
            continue
        if int(expected_count) != int(actual):
            mismatches.append(
                f"{split}: checkpoint trained on {expected_count}, loaded split has {actual}"
            )

    return {
        "checkpoint_dataset": config.get("dataset"),
        "checkpoint_split_sizes": expected,
        "loaded_split_sizes": dict(split_sizes),
        "mismatches": mismatches,
        "matches": not mismatches,
    }


def validate_class_order(class_order: Sequence[str], name: str = "class_order") -> tuple[str, ...]:
    """Reject anything that is not a permutation of the canonical label set."""
    order = tuple(str(label) for label in class_order)
    if len(order) != len(CANONICAL_LABELS) or sorted(order) != sorted(CANONICAL_LABELS):
        raise ValueError(
            f"{name} must be a permutation of {list(CANONICAL_LABELS)}, got {list(order)}"
        )
    return order


@dataclass(frozen=True)
class CandidateOrder:
    """One hypothetical index -> label mapping to be scored."""

    name: str
    rationale: str
    class_order: tuple[str, ...]

    def __post_init__(self) -> None:
        validate_class_order(self.class_order, f"{self.name}.class_order")


def candidate_orders(checkpoint_classes: Sequence[str] | None = None) -> tuple[CandidateOrder, ...]:
    """Return the mappings under comparison, deduplicated when they are identical."""
    canonical = CandidateOrder(
        name="canonical",
        rationale="training_spec.CANONICAL_LABELS (dataset vocabulary order)",
        class_order=CANONICAL_ORDER,
    )

    observed = CHECKPOINT_OBSERVED_ORDER
    if checkpoint_classes is not None:
        observed = validate_class_order(checkpoint_classes, "checkpoint classes")

    metadata = CandidateOrder(
        name="checkpoint_metadata",
        rationale="order listed in the checkpoint's own `classes` field",
        class_order=observed,
    )

    if metadata.class_order == canonical.class_order:
        return (canonical,)
    return (canonical, metadata)


def top1_indices(logits_rows: Sequence[Sequence[float]]) -> list[int]:
    """Argmax of each logit row; ties resolve to the lowest index, as ``torch.argmax`` does."""
    indices: list[int] = []
    for row_number, row in enumerate(logits_rows):
        if len(row) != len(CANONICAL_LABELS):
            raise ValueError(
                f"row {row_number}: expected {len(CANONICAL_LABELS)} logits, got {len(row)}"
            )
        best = 0
        for index in range(1, len(row)):
            if row[index] > row[best]:
                best = index
        indices.append(best)
    return indices


def predict_labels(indices: Sequence[int], class_order: Sequence[str]) -> list[str]:
    """Translate top-1 indices into label names using one candidate mapping."""
    order = validate_class_order(class_order)
    labels: list[str] = []
    for index in indices:
        if not 0 <= index < len(order):
            raise ValueError(f"index {index} is out of range for {len(order)} classes")
        labels.append(order[index])
    return labels


def score_candidate(
    candidate: CandidateOrder,
    y_true: Sequence[str],
    indices: Sequence[int],
) -> dict[str, Any]:
    """Score one candidate mapping against ground truth."""
    if len(y_true) != len(indices):
        raise ValueError("y_true and indices must have the same length")
    y_pred = predict_labels(indices, candidate.class_order)
    return {
        "name": candidate.name,
        "rationale": candidate.rationale,
        "class_order": list(candidate.class_order),
        "metrics": compute_metrics(list(y_true), y_pred, CANONICAL_LABELS),
    }


def _disagreement(left: Sequence[str], right: Sequence[str]) -> int:
    return sum(1 for a, b in zip(left, right) if a != b)


def select_winner(
    scored: Sequence[dict[str, Any]],
    expected_macro_f1: float | None = EXPECTED_VALIDATION_MACRO_F1,
) -> dict[str, Any]:
    """Pick the mapping with the highest macro-F1; report ties instead of guessing."""
    if not scored:
        raise ValueError("no candidates to compare")

    ranked = sorted(
        scored,
        key=lambda c: (-c["metrics"]["macro_f1"], -c["metrics"]["accuracy"]),
    )
    top = ranked[0]
    is_tie = False
    margin: float | None = None
    if len(ranked) > 1:
        margin = round(top["metrics"]["macro_f1"] - ranked[1]["metrics"]["macro_f1"], 6)
        is_tie = abs(top["metrics"]["macro_f1"] - ranked[1]["metrics"]["macro_f1"]) <= TIE_TOLERANCE

    delta = None
    if expected_macro_f1 is not None:
        delta = round(top["metrics"]["macro_f1"] - expected_macro_f1, 6)

    return {
        "winner": None if is_tie else top["name"],
        "winner_class_order": list(top["class_order"]),
        "winner_macro_f1": top["metrics"]["macro_f1"],
        "runner_up": None if len(ranked) < 2 else ranked[1]["name"],
        "margin_macro_f1": margin,
        "is_tie": is_tie,
        "expected_macro_f1": expected_macro_f1,
        "winner_delta_vs_expected": delta,
        "winner_matches_canonical": list(top["class_order"]) == list(CANONICAL_ORDER),
        "verdict": _verdict(top, is_tie, delta),
    }


def _verdict(top: dict[str, Any], is_tie: bool, delta: float | None) -> str:
    if is_tie:
        return "INCONCLUSIVE: both mappings score identically; do not change any code yet."
    if list(top["class_order"]) == list(CANONICAL_ORDER):
        return (
            "CANONICAL ORDER CONFIRMED: the trained head follows the dataset vocabulary order. "
            "The `classes` field in the checkpoint must be treated as stale metadata."
        )
    return (
        "CANONICAL ORDER REFUTED: the trained head follows a different index order. "
        "inference.V3_CLASS_ORDER must use the checkpoint's own order."
    )


def compare_candidates(
    y_true: Sequence[str],
    logits_rows: Sequence[Sequence[float]],
    checkpoint_classes: Sequence[str] | None = None,
    expected_macro_f1: float | None = EXPECTED_VALIDATION_MACRO_F1,
) -> dict[str, Any]:
    """Score every candidate mapping from the same logits and summarize the outcome."""
    if len(y_true) != len(logits_rows):
        raise ValueError(
            f"expected one logit row per label, got {len(logits_rows)} rows and {len(y_true)} labels"
        )

    indices = top1_indices(logits_rows)
    candidates = candidate_orders(checkpoint_classes)
    scored = [score_candidate(candidate, y_true, indices) for candidate in candidates]

    predictions = {
        candidate.name: predict_labels(indices, candidate.class_order) for candidate in candidates
    }
    disagreements = []
    names = [candidate.name for candidate in candidates]
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            disagreements.append(
                {
                    "left": names[i],
                    "right": names[j],
                    "count": _disagreement(predictions[names[i]], predictions[names[j]]),
                }
            )

    return {
        "num_images": len(y_true),
        "predicted_index_counts": {
            str(index): indices.count(index) for index in range(len(CANONICAL_LABELS))
        },
        "candidates": scored,
        "candidate_disagreements": disagreements,
        "selection": select_winner(scored, expected_macro_f1),
    }


def render_markdown(report: dict[str, Any]) -> str:
    """Render the human-readable summary, including confusion matrices."""
    inputs = report.get("inputs", {})
    environment = report.get("environment", {})
    selection = report.get("selection", {})
    lines = [
        "# Food Vision V3 - Empirical Class-Order Verification",
        "",
        f"- Checkpoint: `{inputs.get('checkpoint_path')}`",
        f"- Checkpoint SHA-256: `{inputs.get('checkpoint_sha256')}`",
        f"- Split: `{inputs.get('split')}` ({inputs.get('num_images')} images)",
        f"- Split CSV: `{inputs.get('split_csv_path')}`",
        f"- Split CSV SHA-256: `{inputs.get('split_csv_sha256')}`",
        f"- Image root: `{inputs.get('image_root')}`",
        f"- Checkpoint `classes`: `{inputs.get('checkpoint_classes')}`",
        f"- `inference.V3_CLASS_ORDER`: `{inputs.get('inference_v3_class_order')}`",
        f"- `resolve_v3_class_order(checkpoint)`: `{inputs.get('inference_resolved_order')}`",
        f"- Eval transform: {inputs.get('eval_transform')}",
        f"- Torch: {environment.get('torch')} | torchvision: {environment.get('torchvision')}",
        f"- Device: {environment.get('device')} | Python: {environment.get('python')}",
        f"- Git commit: `{environment.get('git_commit')}`",
        "",
        "## Method",
        "",
        "- One forward pass, `model.eval()`, `torch.no_grad()`, deterministic eval transform",
        "  (Resize/CenterCrop/ToTensor/Normalize), no augmentation, no shuffling.",
        "- Both candidate mappings are applied to the **same** top-1 indices, so any score",
        "  difference can only come from the index -> label mapping, never from inference noise.",
        "- Ground truth comes from the split CSV `normalized_label`, which is always in",
        "  canonical vocabulary order (`fresh`, `semi_fresh`, `rotten`).",
        "",
    ]

    identity = report.get("dataset_identity")
    if identity:
        lines.extend(["## Dataset identity", ""])
        if identity.get("matches"):
            lines.append(
                f"OK: loaded splits match the sizes recorded in the checkpoint "
                f"(`{identity.get('checkpoint_dataset')}`)."
            )
        else:
            lines.append(
                f"WARNING: loaded splits do not match the checkpoint "
                f"(`{identity.get('checkpoint_dataset')}`). Scores below are NOT comparable "
                "to `best_validation_macro_f1`."
            )
            for mismatch in identity.get("mismatches", []):
                lines.append(f"- {mismatch}")
        lines.append("")

    lines.extend(
        [
            "## Scores",
            "",
            "| Candidate | Class order | Macro-F1 | Accuracy | Macro precision | Macro recall |",
            "|---|---|---|---|---|---|",
        ]
    )
    for candidate in report.get("candidates", []):
        metrics = candidate["metrics"]
        lines.append(
            "| {name} | {order} | {f1} | {acc} | {prec} | {rec} |".format(
                name=candidate["name"],
                order=", ".join(candidate["class_order"]),
                f1=metrics["macro_f1"],
                acc=metrics["accuracy"],
                prec=metrics["macro_precision"],
                rec=metrics["macro_recall"],
            )
        )

    for candidate in report.get("candidates", []):
        labels = candidate["metrics"]["labels"]
        lines.extend(
            [
                "",
                f"## Per-class - {candidate['name']}",
                "",
                "| Label | Precision | Recall | F1 | Support |",
                "|---|---|---|---|---|",
            ]
        )
        for label in labels:
            row = candidate["metrics"]["per_class"][label]
            lines.append(
                f"| {label} | {row['precision']} | {row['recall']} | {row['f1']} | {row['support']} |"
            )

        lines.extend(
            [
                "",
                f"Confusion matrix - {candidate['name']} (rows = truth, columns = predicted):",
                "",
                "| truth \\ pred | " + " | ".join(labels) + " |",
                "|---|" + "---|" * len(labels),
            ]
        )
        for label, row in zip(labels, candidate["metrics"]["confusion_matrix"]):
            lines.append(f"| {label} | " + " | ".join(str(value) for value in row) + " |")

    lines.extend(
        [
            "",
            "## Predicted index distribution",
            "",
            "| Index | Canonical label | Predictions |",
            "|---|---|---|",
        ]
    )
    index_counts = report.get("predicted_index_counts", {})
    for index, label in enumerate(CANONICAL_ORDER):
        lines.append(f"| {index} | {label} | {index_counts.get(str(index), 0)} |")

    disagreements = report.get("candidate_disagreements", [])
    if disagreements:
        lines.extend(["", "## Candidate disagreement", ""])
        for entry in disagreements:
            lines.append(
                f"- `{entry['left']}` vs `{entry['right']}`: "
                f"{entry['count']} differing predictions out of {report.get('num_images')}"
            )

    lines.extend(
        [
            "",
            "## Verdict",
            "",
            f"- Winner: **{selection.get('winner')}**",
            f"- Winning class order: `{selection.get('winner_class_order')}`",
            f"- Margin (macro-F1): {selection.get('margin_macro_f1')}",
            f"- Delta vs recorded `best_validation_macro_f1`: {selection.get('winner_delta_vs_expected')}",
            "",
            f"**{selection.get('verdict')}**",
            "",
        ]
    )
    return "\n".join(lines)
