"""Adjudicate cross-split near-duplicate candidates, generate contact sheets, and optionally regenerate v2 splits."""

from __future__ import annotations

import argparse
import csv
import sys
from collections import Counter
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from food_vision.adjudication import (
    AdjudicatedPair,
    build_contact_sheet,
    classify_candidate_pair,
    merge_confirmed_groups,
    screen_aug_family_vs_singletons,
)
from food_vision.grouping import PreparedRecord
from food_vision.splitting import split_dataset_by_group, summarize_split_counts
from food_vision.validation_gate import load_csv_rows, verify_splits
from prepare_dataset import _write_records_csv, _write_source_groups_csv


def _write_review_csv(pairs: list[AdjudicatedPair], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "path_a", "split_a", "group_a", "label_a", "phash_a",
        "path_b", "split_b", "group_b", "label_b", "phash_b",
        "hamming_distance", "same_folder", "timestamp_a", "timestamp_b",
        "time_diff_seconds", "adjudication", "reason",
    ]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        for p in pairs:
            w.writerow({
                "path_a": p.path_a, "split_a": p.split_a, "group_a": p.group_a,
                "label_a": p.label_a, "phash_a": p.phash_a,
                "path_b": p.path_b, "split_b": p.split_b, "group_b": p.group_b,
                "label_b": p.label_b, "phash_b": p.phash_b,
                "hamming_distance": p.hamming_distance, "same_folder": p.same_folder,
                "timestamp_a": p.timestamp_a, "timestamp_b": p.timestamp_b,
                "time_diff_seconds": "" if p.time_diff_seconds is None else p.time_diff_seconds,
                "adjudication": p.adjudication, "reason": p.reason,
            })


def _load_prepared_records(prepared_dir: Path) -> list[PreparedRecord]:
    rows = load_csv_rows(prepared_dir / "corrected-label-manifest.csv")
    return [
        PreparedRecord(
            relative_path=r["relative_path"],
            folder_name=r["folder_name"],
            normalized_label=r["normalized_label"],
            sha256=r["sha256"],
            is_valid=(r["is_valid"] == "True"),
            source_group_id=r["source_group_id"],
            lineage_evidence=r["lineage_evidence"],
            split_eligible=(r["split_eligible"] == "True"),
            quarantine_reason=r["quarantine_reason"],
        )
        for r in rows
    ]


def run_adjudication(
    dataset_root: Path,
    prepared_v1_dir: Path,
    validation_v1_dir: Path,
    inventory_csv: Path,
    adjudication_dir: Path,
    prepared_v2_dir: Path,
    seed: int = 42,
) -> dict:
    cand_rows = load_csv_rows(validation_v1_dir / "near-duplicate-candidates.csv")
    cross_rows = [r for r in cand_rows if r.get("cross_split") == "True"]
    adjudicated = sorted(
        (classify_candidate_pair(r) for r in cross_rows),
        key=lambda p: (p.hamming_distance, p.adjudication, p.path_a, p.path_b),
    )

    adjudication_dir.mkdir(parents=True, exist_ok=True)
    _write_review_csv(adjudicated, adjudication_dir / "cross-split-review.csv")

    dist2 = [p for p in adjudicated if p.hamming_distance == 2]
    dist4 = [p for p in adjudicated if p.hamming_distance == 4]
    dist6 = [p for p in adjudicated if p.hamming_distance == 6]

    sheets_dir = adjudication_dir / "contact-sheets"
    if dist2:
        build_contact_sheet(dist2[:18], dataset_root, sheets_dir / "dist2_pairs_1.png")
        if len(dist2) > 18:
            build_contact_sheet(dist2[18:], dataset_root, sheets_dir / "dist2_pairs_2.png")
    if dist4:
        build_contact_sheet(dist4[:20], dataset_root, sheets_dir / "dist4_sample.png")
    if dist6:
        build_contact_sheet(dist6[:20], dataset_root, sheets_dir / "dist6_sample.png")

    # Task 5: aug_family vs singletons cross-split screening
    inv_rows = load_csv_rows(inventory_csv)
    phash_by_path = {r["relative_path"].replace("\\", "/"): (r.get("phash") or "").strip() for r in inv_rows}
    eligible_with_split: list[dict[str, str]] = []
    for s in ("train", "val", "test"):
        for r in load_csv_rows(prepared_v1_dir / f"{s}.csv"):
            eligible_with_split.append({**r, "split": s})

    aug_vs_sing = screen_aug_family_vs_singletons(eligible_with_split, phash_by_path, hamming_threshold=4)
    aug_csv = adjudication_dir / "aug-vs-singleton-candidates.csv"
    with open(aug_csv, "w", newline="", encoding="utf-8") as f:
        fields = ["path_a", "split_a", "group_a", "evidence_a", "path_b", "split_b", "group_b", "evidence_b", "hamming_distance"]
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(aug_vs_sing)

    confirmed_pairs = [(p.path_a, p.path_b) for p in adjudicated if p.adjudication == "confirmed_same_session"]
    adj_counts = Counter(p.adjudication for p in adjudicated)

    v2_generated = False
    v2_verify: dict = {}
    v2_split_counts: dict = {}
    confirmed_cross_split_after_v2 = 0

    if confirmed_pairs:
        v2_generated = True
        records_v1 = _load_prepared_records(prepared_v1_dir)
        records_v2 = merge_confirmed_groups(records_v1, confirmed_pairs)

        prepared_v2_dir.mkdir(parents=True, exist_ok=True)
        _write_records_csv(records_v2, prepared_v2_dir / "corrected-label-manifest.csv")
        _write_source_groups_csv(records_v2, prepared_v2_dir / "source-groups.csv")

        split_res = split_dataset_by_group(records_v2, seed=seed)
        _write_records_csv(split_res.train, prepared_v2_dir / "train.csv")
        _write_records_csv(split_res.val, prepared_v2_dir / "val.csv")
        _write_records_csv(split_res.test, prepared_v2_dir / "test.csv")

        v2_verify = verify_splits(prepared_v2_dir, dataset_root)
        v2_split_counts = {
            "train": summarize_split_counts(split_res.train),
            "val": summarize_split_counts(split_res.val),
            "test": summarize_split_counts(split_res.test),
        }
        split_lookup = {r.relative_path: "train" for r in split_res.train}
        split_lookup.update({r.relative_path: "val" for r in split_res.val})
        split_lookup.update({r.relative_path: "test" for r in split_res.test})
        confirmed_cross_split_after_v2 = sum(
            1 for pa, pb in confirmed_pairs if split_lookup.get(pa) != split_lookup.get(pb)
        )

    report_lines = [
        "# FoodLoop Food Vision — Near-Duplicate Adjudication Report",
        "",
        f"- **Cross-split candidates reviewed:** {len(adjudicated)} (dist=2: {len(dist2)}, dist=4: {len(dist4)}, dist=6: {len(dist6)})",
        f"- **Confirmed same-session pairs (`confirmed_same_session`):** {adj_counts.get('confirmed_same_session', 0)}",
        f"- **Uncertain candidates (`uncertain_candidate`):** {adj_counts.get('uncertain_candidate', 0)}",
        f"- **Likely false positives (`likely_false_positive`):** {adj_counts.get('likely_false_positive', 0)}",
        f"- **Cross-family `confirmed_aug_family` <-> `singleton` candidates (dist <= 4):** {len(aug_vs_sing)}",
        f"- **New split version (`AgriFreshNET-prepared-v2`) generated:** {v2_generated}",
    ]
    if v2_generated:
        report_lines.extend([
            "",
            "## V2 Split Verification",
            f"- **Split totals:** {v2_verify.get('split_totals')}",
            f"- **Per-class counts:** {v2_split_counts}",
            f"- **Cross-split SHA-256 overlap:** {v2_verify.get('sha_overlap_count')}",
            f"- **Cross-split source_group_id overlap:** {v2_verify.get('group_overlap_count')}",
            f"- **Confirmed pairs still cross-split in v2:** {confirmed_cross_split_after_v2}",
        ])
    (adjudication_dir / "adjudication-report.md").write_text("\n".join(report_lines) + "\n", encoding="utf-8")

    return {
        "reviewed": len(adjudicated),
        "adj_counts": dict(adj_counts),
        "aug_vs_sing": len(aug_vs_sing),
        "v2_generated": v2_generated,
        "v2_verify": v2_verify,
        "v2_split_counts": v2_split_counts,
        "confirmed_cross_split_after_v2": confirmed_cross_split_after_v2,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Adjudicate cross-split near-duplicate candidates.")
    parser.add_argument("--dataset-root", required=True)
    parser.add_argument("--prepared-v1-dir", required=True)
    parser.add_argument("--validation-v1-dir", required=True)
    parser.add_argument("--inventory-csv", required=True)
    parser.add_argument("--adjudication-dir", required=True)
    parser.add_argument("--prepared-v2-dir", required=True)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    res = run_adjudication(
        Path(args.dataset_root),
        Path(args.prepared_v1_dir),
        Path(args.validation_v1_dir),
        Path(args.inventory_csv),
        Path(args.adjudication_dir),
        Path(args.prepared_v2_dir),
        seed=args.seed,
    )
    print(f"Adjudication complete: reviewed={res['reviewed']}, counts={res['adj_counts']}, v2={res['v2_generated']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
