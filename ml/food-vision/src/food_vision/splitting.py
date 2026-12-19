"""Deterministic group-aware stratified train/val/test splitting and leakage checks."""

from __future__ import annotations

import random
from collections import Counter, defaultdict
from dataclasses import dataclass

from .grouping import PreparedRecord


@dataclass(frozen=True)
class SplitResult:
    train: list[PreparedRecord]
    val: list[PreparedRecord]
    test: list[PreparedRecord]
    seed: int
    leakage_checks: dict[str, bool]


def split_dataset_by_group(
    records: list[PreparedRecord],
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
    seed: int = 42,
) -> SplitResult:
    """Split split_eligible records into deterministic stratified 70/15/15 splits by source_group_id."""
    if abs((train_ratio + val_ratio + test_ratio) - 1.0) > 1e-6:
        raise ValueError("Split ratios must sum to 1.0")

    eligible = [r for r in records if r.split_eligible]
    groups: dict[str, list[PreparedRecord]] = defaultdict(list)
    for r in eligible:
        groups[r.source_group_id].append(r)

    # Verify each group has a single consistent label
    groups_by_label: dict[str, list[tuple[str, list[PreparedRecord]]]] = defaultdict(list)
    for gid, members in sorted(groups.items()):
        labels = {m.normalized_label for m in members}
        if len(labels) != 1:
            raise ValueError(f"Group {gid} has mixed labels: {sorted(labels)}")
        lbl = next(iter(labels))
        groups_by_label[lbl].append((gid, members))

    rng = random.Random(seed)
    split_buckets: dict[str, list[PreparedRecord]] = {"train": [], "val": [], "test": []}
    ratios = {"train": train_ratio, "val": val_ratio, "test": test_ratio}

    for lbl in sorted(groups_by_label.keys()):
        lbl_groups = list(groups_by_label[lbl])
        rng.shuffle(lbl_groups)
        total_lbl = sum(len(m) for _, m in lbl_groups)
        targets = {s: total_lbl * r for s, r in ratios.items()}
        counts = {"train": 0, "val": 0, "test": 0}

        for _gid, members in lbl_groups:
            # Pick split with highest relative deficit
            best_split = max(
                ("train", "val", "test"),
                key=lambda s: (targets[s] - counts[s]) / max(targets[s], 1.0),
            )
            split_buckets[best_split].extend(members)
            counts[best_split] += len(members)

    checks = verify_split_isolation(split_buckets["train"], split_buckets["val"], split_buckets["test"])
    return SplitResult(
        train=sorted(split_buckets["train"], key=lambda r: r.relative_path),
        val=sorted(split_buckets["val"], key=lambda r: r.relative_path),
        test=sorted(split_buckets["test"], key=lambda r: r.relative_path),
        seed=seed,
        leakage_checks=checks,
    )


def verify_split_isolation(
    train: list[PreparedRecord],
    val: list[PreparedRecord],
    test: list[PreparedRecord],
) -> dict[str, bool]:
    """Verify zero group overlap, zero SHA-256 overlap, and zero quarantined items across splits."""
    t_grp = {r.source_group_id for r in train}
    v_grp = {r.source_group_id for r in val}
    x_grp = {r.source_group_id for r in test}

    t_sha = {r.sha256 for r in train if r.sha256}
    v_sha = {r.sha256 for r in val if r.sha256}
    x_sha = {r.sha256 for r in test if r.sha256}

    no_group_leakage = (
        len(t_grp & v_grp) == 0 and len(t_grp & x_grp) == 0 and len(v_grp & x_grp) == 0
    )
    no_sha256_leakage = (
        len(t_sha & v_sha) == 0 and len(t_sha & x_sha) == 0 and len(v_sha & x_sha) == 0
    )
    no_quarantined = all(r.split_eligible and r.quarantine_reason == "" for r in train + val + test)

    return {
        "no_group_leakage": no_group_leakage,
        "no_sha256_leakage": no_sha256_leakage,
        "no_quarantined_in_splits": no_quarantined,
    }


def summarize_split_counts(records: list[PreparedRecord]) -> dict[str, int]:
    return dict(sorted(Counter(r.normalized_label for r in records).items()))
