"""Generate corrected label manifest, source groups, and 70/15/15 splits from an existing audit inventory."""

from __future__ import annotations

import argparse
import csv
import sys
from collections import Counter
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.grouping import PreparedRecord, build_source_groups
from food_vision.splitting import split_dataset_by_group, summarize_split_counts


def _write_records_csv(records: list[PreparedRecord], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "relative_path",
        "folder_name",
        "normalized_label",
        "sha256",
        "is_valid",
        "source_group_id",
        "lineage_evidence",
        "split_eligible",
        "quarantine_reason",
    ]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in records:
            writer.writerow({
                "relative_path": r.relative_path,
                "folder_name": r.folder_name,
                "normalized_label": r.normalized_label,
                "sha256": r.sha256,
                "is_valid": r.is_valid,
                "source_group_id": r.source_group_id,
                "lineage_evidence": r.lineage_evidence,
                "split_eligible": r.split_eligible,
                "quarantine_reason": r.quarantine_reason,
            })


def _write_source_groups_csv(records: list[PreparedRecord], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    by_gid: dict[str, list[PreparedRecord]] = {}
    for r in records:
        by_gid.setdefault(r.source_group_id, []).append(r)

    fieldnames = [
        "source_group_id",
        "member_count",
        "eligible_count",
        "labels",
        "lineage_evidence",
        "sample_paths",
    ]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for gid in sorted(by_gid.keys()):
            members = by_gid[gid]
            writer.writerow({
                "source_group_id": gid,
                "member_count": len(members),
                "eligible_count": sum(1 for m in members if m.split_eligible),
                "labels": ",".join(sorted({m.normalized_label for m in members})),
                "lineage_evidence": ",".join(sorted({m.lineage_evidence for m in members})),
                "sample_paths": " | ".join(m.relative_path for m in sorted(members, key=lambda x: x.relative_path)[:3]),
            })


def run_preparation(inventory_csv: Path, output_dir: Path, seed: int = 42) -> dict:
    with open(inventory_csv, "r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    records = build_source_groups(rows)
    output_dir.mkdir(parents=True, exist_ok=True)

    _write_records_csv(records, output_dir / "corrected-label-manifest.csv")
    _write_source_groups_csv(records, output_dir / "source-groups.csv")

    split_res = split_dataset_by_group(records, seed=seed)
    _write_records_csv(split_res.train, output_dir / "train.csv")
    _write_records_csv(split_res.val, output_dir / "val.csv")
    _write_records_csv(split_res.test, output_dir / "test.csv")

    folder_counts = Counter(r.folder_name for r in records)
    label_counts = Counter(r.normalized_label for r in records)
    quarantine_counts = Counter(r.quarantine_reason for r in records if not r.split_eligible)
    evidence_counts = Counter(r.lineage_evidence for r in records)
    total_groups = len({r.source_group_id for r in records})
    confirmed_groups = len({r.source_group_id for r in records if r.lineage_evidence in ("confirmed_aug_family", "exact_sha256_group")})
    uncertain_groups = total_groups - confirmed_groups

    t_counts = summarize_split_counts(split_res.train)
    v_counts = summarize_split_counts(split_res.val)
    x_counts = summarize_split_counts(split_res.test)

    report_lines = [
        "# FoodLoop Food Vision — Dataset Preparation Report",
        "",
        f"- **Source inventory:** `{inventory_csv}`",
        f"- **Output directory:** `{output_dir}`",
        f"- **Random seed:** `{seed}`",
        f"- **Total records:** {len(records)}",
        f"- **Distinct folders:** {len(folder_counts)}",
        f"- **All folders == 590 images:** {all(v == 590 for v in folder_counts.values())}",
        "",
        "## 1. Corrected Class Distribution (All Records)",
    ]
    for lbl, cnt in sorted(label_counts.items()):
        report_lines.append(f"- `{lbl}`: {cnt}")

    report_lines.extend([
        "",
        "## 2. Quarantine & Duplicate Handling",
        f"- **Eligible for splits:** {sum(1 for r in records if r.split_eligible)}",
        f"- **Quarantined (excluded from splits):** {sum(1 for r in records if not r.split_eligible)}",
    ])
    for reason, cnt in sorted(quarantine_counts.items()):
        report_lines.append(f"  - `{reason}`: {cnt}")

    report_lines.extend([
        "",
        "## 3. Source Grouping & Lineage",
        f"- **Total source groups:** {total_groups}",
        f"- **Confirmed multi-image/hash groups:** {confirmed_groups}",
        f"- **Singleton groups (unverified near-duplicates):** {uncertain_groups}",
    ])
    for ev, cnt in sorted(evidence_counts.items()):
        report_lines.append(f"  - `{ev}` (records): {cnt}")

    report_lines.extend([
        "",
        "## 4. Split Counts (70% / 15% / 15%, Group-Aware & Stratified)",
        f"- **Train ({len(split_res.train)}):** {t_counts}",
        f"- **Val ({len(split_res.val)}):** {v_counts}",
        f"- **Test ({len(split_res.test)}):** {x_counts}",
        "",
        "## 5. Leakage Checks",
    ])
    for k, ok in split_res.leakage_checks.items():
        report_lines.append(f"- `{k}`: {'PASS' if ok else 'FAIL'}")

    report_lines.extend([
        "",
        "## 6. Known Limitations",
        "- Near-duplicate pHash was disabled during the initial audit, so unprefixed visual near-duplicates (if any) are not grouped.",
        "- Singleton images without `aug_<N>_` prefixes are marked `singleton_unverified_near_dup`.",
    ])

    (output_dir / "preparation-report.md").write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    return {
        "total": len(records),
        "label_counts": dict(label_counts),
        "quarantine_counts": dict(quarantine_counts),
        "total_groups": total_groups,
        "confirmed_groups": confirmed_groups,
        "uncertain_groups": uncertain_groups,
        "train_counts": t_counts,
        "val_counts": v_counts,
        "test_counts": x_counts,
        "leakage_checks": split_res.leakage_checks,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Prepare corrected labels, source groups, and splits.")
    parser.add_argument("--inventory-csv", required=True, help="Path to existing dataset-inventory.csv")
    parser.add_argument("--output-dir", required=True, help="New versioned output directory")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for deterministic splitting")
    args = parser.parse_args()

    res = run_preparation(Path(args.inventory_csv), Path(args.output_dir), seed=args.seed)
    print(f"Prepared {res['total']} records; leakage checks: {res['leakage_checks']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
