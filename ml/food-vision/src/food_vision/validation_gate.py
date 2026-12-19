"""Independent split verification and indexed pHash near-duplicate screening."""

from __future__ import annotations

import csv
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

from .duplicates import hamming_distance_hex

VALID_LABELS = {"fresh", "rotten", "semi_fresh"}


@dataclass(frozen=True)
class NearDuplicateCandidate:
    path_a: str
    split_a: str
    group_a: str
    label_a: str
    phash_a: str
    path_b: str
    split_b: str
    group_b: str
    label_b: str
    phash_b: str
    hamming_distance: int
    cross_split: bool
    review_status: str  # "identical_phash_candidate" | "near_duplicate_candidate"


def load_csv_rows(path: Path) -> list[dict[str, str]]:
    with open(path, "r", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def verify_splits(
    prepared_dir: Path,
    dataset_root: Path,
) -> dict:
    """Independently verify split CSVs against raw files and corrected-label-manifest.csv."""
    manifest_rows = load_csv_rows(prepared_dir / "corrected-label-manifest.csv")
    split_rows: dict[str, list[dict[str, str]]] = {
        s: load_csv_rows(prepared_dir / f"{s}.csv") for s in ("train", "val", "test")
    }

    expected_eligible = sum(1 for r in manifest_rows if r.get("split_eligible") == "True")
    actual_total = sum(len(rows) for rows in split_rows.values())

    missing_paths: list[str] = []
    invalid_labels: list[str] = []
    quarantined_in_splits: list[str] = []
    split_counts: dict[str, dict[str, int]] = {}
    split_groups: dict[str, set[str]] = {}
    split_shas: dict[str, set[str]] = {}

    for split_name, rows in split_rows.items():
        lbl_counter: Counter[str] = Counter()
        groups: set[str] = set()
        shas: set[str] = set()
        for r in rows:
            rel = r["relative_path"]
            if not (dataset_root / rel).is_file():
                missing_paths.append(f"{split_name}:{rel}")
            lbl = r["normalized_label"]
            if lbl not in VALID_LABELS:
                invalid_labels.append(f"{split_name}:{rel}:{lbl}")
            lbl_counter[lbl] += 1
            if r.get("split_eligible") != "True" or (r.get("quarantine_reason") or "") != "":
                quarantined_in_splits.append(f"{split_name}:{rel}")
            groups.add(r["source_group_id"])
            if r.get("sha256"):
                shas.add(r["sha256"])

        split_counts[split_name] = dict(sorted(lbl_counter.items()))
        split_groups[split_name] = groups
        split_shas[split_name] = shas

    group_overlap = (
        len(split_groups["train"] & split_groups["val"])
        + len(split_groups["train"] & split_groups["test"])
        + len(split_groups["val"] & split_groups["test"])
    )
    sha_overlap = (
        len(split_shas["train"] & split_shas["val"])
        + len(split_shas["train"] & split_shas["test"])
        + len(split_shas["val"] & split_shas["test"])
    )

    return {
        "expected_eligible": expected_eligible,
        "actual_total": actual_total,
        "reconciles_eligible": expected_eligible == actual_total,
        "split_counts": split_counts,
        "split_totals": {s: len(rows) for s, rows in split_rows.items()},
        "missing_paths_count": len(missing_paths),
        "missing_paths_sample": missing_paths[:10],
        "invalid_labels_count": len(invalid_labels),
        "quarantined_in_splits_count": len(quarantined_in_splits),
        "group_overlap_count": group_overlap,
        "sha_overlap_count": sha_overlap,
    }


def screen_near_duplicates_indexed(
    items: list[dict[str, str]],
    hamming_threshold: int = 6,
) -> list[NearDuplicateCandidate]:
    """Screen 64-bit hex pHashes using 8-band (8-bit) multi-index bucketing.

    By the pigeonhole principle, any two 64-bit hashes with Hamming distance <= 7
    must share at least one identical 8-bit band (2 hex chars), guaranteeing 100% recall
    for hamming_threshold <= 7 without O(n^2) all-pairs comparison.
    """
    buckets: dict[tuple[int, str], list[int]] = defaultdict(list)
    valid_items: list[dict[str, str]] = []

    for it in items:
        ph = (it.get("phash") or "").strip().lower()
        if len(ph) == 16:
            idx = len(valid_items)
            valid_items.append(it)
            for band in range(8):
                key = (band, ph[band * 2 : band * 2 + 2])
                buckets[key].append(idx)

    candidate_pairs: set[tuple[int, int]] = set()
    for indices in buckets.values():
        if len(indices) < 2:
            continue
        for i_pos in range(len(indices)):
            a = indices[i_pos]
            for j_pos in range(i_pos + 1, len(indices)):
                b = indices[j_pos]
                pair = (a, b) if a < b else (b, a)
                candidate_pairs.add(pair)

    results: list[NearDuplicateCandidate] = []
    for i, j in sorted(candidate_pairs):
        a = valid_items[i]
        b = valid_items[j]
        dist = hamming_distance_hex(a["phash"], b["phash"])
        if dist <= hamming_threshold:
            cross_split = a["split"] != b["split"]
            status = "identical_phash_candidate" if dist == 0 else "near_duplicate_candidate"
            results.append(
                NearDuplicateCandidate(
                    path_a=a["relative_path"],
                    split_a=a["split"],
                    group_a=a["source_group_id"],
                    label_a=a["normalized_label"],
                    phash_a=a["phash"],
                    path_b=b["relative_path"],
                    split_b=b["split"],
                    group_b=b["source_group_id"],
                    label_b=b["normalized_label"],
                    phash_b=b["phash"],
                    hamming_distance=dist,
                    cross_split=cross_split,
                    review_status=status,
                )
            )
    return results
