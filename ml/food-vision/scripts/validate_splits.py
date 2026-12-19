"""Phase 5B Final Validation Gate: verify splits and screen singletons for near-duplicates."""

from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.validation_gate import (
    NearDuplicateCandidate,
    load_csv_rows,
    screen_near_duplicates_indexed,
    verify_splits,
)


def _write_candidates_csv(candidates: list[NearDuplicateCandidate], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "path_a",
        "split_a",
        "group_a",
        "label_a",
        "phash_a",
        "path_b",
        "split_b",
        "group_b",
        "label_b",
        "phash_b",
        "hamming_distance",
        "cross_split",
        "review_status",
    ]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for c in candidates:
            writer.writerow({
                "path_a": c.path_a,
                "split_a": c.split_a,
                "group_a": c.group_a,
                "label_a": c.label_a,
                "phash_a": c.phash_a,
                "path_b": c.path_b,
                "split_b": c.split_b,
                "group_b": c.group_b,
                "label_b": c.label_b,
                "phash_b": c.phash_b,
                "hamming_distance": c.hamming_distance,
                "cross_split": c.cross_split,
                "review_status": c.review_status,
            })


def run_validation_gate(
    prepared_dir: Path,
    inventory_csv: Path,
    dataset_root: Path,
    output_dir: Path,
    hamming_threshold: int = 6,
) -> dict:
    split_summary = verify_splits(prepared_dir, dataset_root)

    inv_rows = load_csv_rows(inventory_csv)
    phash_by_path = {
        r["relative_path"].replace("\\", "/"): (r.get("phash") or "").strip()
        for r in inv_rows
    }

    singletons: list[dict[str, str]] = []
    for split_name in ("train", "val", "test"):
        for r in load_csv_rows(prepared_dir / f"{split_name}.csv"):
            if r.get("lineage_evidence") == "singleton_unverified_near_dup":
                rel = r["relative_path"].replace("\\", "/")
                singletons.append({
                    "relative_path": rel,
                    "split": split_name,
                    "source_group_id": r["source_group_id"],
                    "normalized_label": r["normalized_label"],
                    "phash": phash_by_path.get(rel, ""),
                })

    candidates = screen_near_duplicates_indexed(singletons, hamming_threshold=hamming_threshold)
    cross_split_candidates = [c for c in candidates if c.cross_split]

    output_dir.mkdir(parents=True, exist_ok=True)
    _write_candidates_csv(candidates, output_dir / "near-duplicate-candidates.csv")

    report_lines = [
        "# FoodLoop Food Vision — Phase 5B Final Validation Report",
        "",
        f"- **Prepared dataset:** `{prepared_dir}`",
        f"- **Original dataset:** `{dataset_root}`",
        f"- **Inventory pHash source:** `{inventory_csv}`",
        f"- **pHash Hamming threshold:** `<= {hamming_threshold}` (8-band 8-bit indexed screening)",
        "",
        "## 1. Independent Split Verification",
        f"- **Expected eligible records:** {split_summary['expected_eligible']}",
        f"- **Actual total split records:** {split_summary['actual_total']} (reconciles={split_summary['reconciles_eligible']})",
        f"- **Split totals:** {split_summary['split_totals']}",
        f"- **Per-class counts:** {split_summary['split_counts']}",
        f"- **Missing image paths on disk:** {split_summary['missing_paths_count']}",
        f"- **Invalid labels:** {split_summary['invalid_labels_count']}",
        f"- **Quarantined records in splits:** {split_summary['quarantined_in_splits_count']}",
        f"- **Cross-split SHA-256 overlap:** {split_summary['sha_overlap_count']}",
        f"- **Cross-split source_group_id overlap:** {split_summary['group_overlap_count']}",
        "",
        "## 2. Singleton Near-Duplicate Screening",
        f"- **Singletons screened:** {len(singletons)}",
        f"- **Near-duplicate candidate pairs (total):** {len(candidates)}",
        f"- **Cross-split near-duplicate candidate pairs:** {len(cross_split_candidates)}",
        "",
        "## 3. Known Limitations",
        "- Screening covers the singleton groups (`singleton_unverified_near_dup`); `confirmed_aug_family` groups are already kept intact within their assigned split.",
        "- pHash candidates are flagged for review and are not automatically deleted or quarantined.",
    ]
    (output_dir / "final-validation-report.md").write_text("\n".join(report_lines) + "\n", encoding="utf-8")

    return {
        "split_summary": split_summary,
        "singletons_screened": len(singletons),
        "candidates_total": len(candidates),
        "cross_split_candidates": len(cross_split_candidates),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify prepared splits and screen singletons for near-duplicates.")
    parser.add_argument("--prepared-dir", required=True, help="Prepared dataset directory")
    parser.add_argument("--inventory-csv", required=True, help="Original dataset-inventory.csv with phash")
    parser.add_argument("--dataset-root", required=True, help="Original dataset root directory")
    parser.add_argument("--output-dir", required=True, help="New versioned validation output directory")
    parser.add_argument("--hamming-threshold", type=int, default=6, help="pHash Hamming distance threshold")
    args = parser.parse_args()

    res = run_validation_gate(
        Path(args.prepared_dir),
        Path(args.inventory_csv),
        Path(args.dataset_root),
        Path(args.output_dir),
        hamming_threshold=args.hamming_threshold,
    )
    print(
        f"Validation complete: splits={res['split_summary']['split_totals']}, "
        f"singletons={res['singletons_screened']}, "
        f"candidates={res['candidates_total']}, "
        f"cross_split={res['cross_split_candidates']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
