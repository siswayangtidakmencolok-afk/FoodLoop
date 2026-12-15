"""Generate dataset audit manifests and markdown reports."""

from __future__ import annotations

import csv
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

from .duplicates import DuplicateRecord, ImageHashes
from .image_validation import ImageValidationResult
from .labels import LabelAnalysis


@dataclass
class AuditRecord:
    relative_path: str
    validation: ImageValidationResult
    hashes: ImageHashes | None
    label: LabelAnalysis | None
    source_group_id: str = "unknown"


def write_inventory_csv(records: list[AuditRecord], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "relative_path",
        "is_valid",
        "format",
        "width",
        "height",
        "pixel_count",
        "file_size_bytes",
        "sha256",
        "pixel_hash",
        "phash",
        "normalized_label",
        "dir_label",
        "filename_label",
        "metadata_label",
        "label_source",
        "augmentation_hint",
        "source_group_id",
        "is_quarantined",
        "quarantine_reason",
        "error",
    ]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in records:
            writer.writerow({
                "relative_path": r.relative_path,
                "is_valid": r.validation.is_valid,
                "format": r.validation.format_name or "",
                "width": r.validation.width or "",
                "height": r.validation.height or "",
                "pixel_count": r.validation.pixel_count or "",
                "file_size_bytes": r.validation.file_size_bytes,
                "sha256": r.hashes.sha256 if r.hashes else "",
                "pixel_hash": r.hashes.pixel_hash if r.hashes else "",
                "phash": r.hashes.phash if r.hashes else "",
                "normalized_label": r.label.normalized_label if r.label else "unknown",
                "dir_label": r.label.dir_label or "" if r.label else "",
                "filename_label": r.label.filename_label or "" if r.label else "",
                "metadata_label": r.label.metadata_label or "" if r.label else "",
                "label_source": r.label.label_source if r.label else "none",
                "augmentation_hint": r.label.augmentation_hint if r.label else False,
                "source_group_id": r.source_group_id,
                "is_quarantined": (not r.validation.is_valid) or (r.label.is_quarantined if r.label else True),
                "quarantine_reason": r.validation.error or (r.label.quarantine_reason if r.label else "unlabeled") or "",
                "error": r.validation.error or "",
            })


def write_quarantine_csv(records: list[AuditRecord], duplicates: list[DuplicateRecord], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = ["relative_path", "reason", "details", "review_status"]
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for r in records:
            if not r.validation.is_valid:
                writer.writerow({
                    "relative_path": r.relative_path,
                    "reason": "invalid_image",
                    "details": r.validation.error or "",
                    "review_status": "quarantined",
                })
            elif r.label and r.label.is_quarantined:
                writer.writerow({
                    "relative_path": r.relative_path,
                    "reason": r.label.quarantine_reason or "ambiguous_label",
                    "details": f"dir={r.label.dir_label}, file={r.label.filename_label}, meta={r.label.metadata_label}",
                    "review_status": "quarantined",
                })
        for d in duplicates:
            writer.writerow({
                "relative_path": d.duplicate_candidate,
                "reason": f"duplicate_{d.method}",
                "details": f"original={d.original_candidate}, hamming={d.hamming_distance}",
                "review_status": d.review_status,
            })


def write_class_distribution_csv(records: list[AuditRecord], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    counts: Counter[str] = Counter()
    for r in records:
        if r.validation.is_valid and r.label:
            counts[r.label.normalized_label] += 1
        elif r.validation.is_valid:
            counts["unknown"] += 1
    with open(out_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["label", "count"])
        writer.writeheader()
        for label, count in sorted(counts.items()):
            writer.writerow({"label": label, "count": count})


def write_audit_report_md(
    source_path: str,
    records: list[AuditRecord],
    duplicates: list[DuplicateRecord],
    out_path: Path,
) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    total = len(records)
    if total == 0:
        content = (
            "# FoodLoop Food Vision — Dataset Audit Report\n\n"
            f"- **Source:** `{source_path}`\n"
            "- **Status:** Dataset has not yet been audited (0 files found).\n"
        )
        out_path.write_text(content, encoding="utf-8")
        return

    valid_count = sum(1 for r in records if r.validation.is_valid)
    invalid_count = total - valid_count
    widths = [r.validation.width for r in records if r.validation.is_valid and r.validation.width]
    heights = [r.validation.height for r in records if r.validation.is_valid and r.validation.height]

    label_counts = Counter(r.label.normalized_label for r in records if r.validation.is_valid and r.label)
    aug_count = sum(1 for r in records if r.label and r.label.augmentation_hint)
    sha_dups = sum(1 for d in duplicates if d.method == "sha256")
    pix_dups = sum(1 for d in duplicates if d.method == "pixel_hash")
    phash_dups = sum(1 for d in duplicates if d.method == "phash")

    lines = [
        "# FoodLoop Food Vision — Dataset Audit Report",
        "",
        f"- **Source:** `{source_path}`",
        f"- **Total files inspected:** {total}",
        f"- **Valid images:** {valid_count}",
        f"- **Invalid/corrupted images:** {invalid_count}",
        f"- **Width range:** {min(widths) if widths else 'N/A'}–{max(widths) if widths else 'N/A'} px",
        f"- **Height range:** {min(heights) if heights else 'N/A'}–{max(heights) if heights else 'N/A'} px",
        "",
        "## Class Distribution (Valid Images)",
    ]
    for lbl, cnt in sorted(label_counts.items()):
        lines.append(f"- `{lbl}`: {cnt}")

    lines.extend([
        "",
        "## Duplicate & Lineage Summary",
        f"- **Exact SHA-256 duplicates:** {sha_dups}",
        f"- **Decoded-pixel duplicates:** {pix_dups}",
        f"- **Near-duplicate candidates (pHash):** {phash_dups}",
        f"- **Potential offline-augmented filenames:** {aug_count}",
        "",
        "## Limitations",
        "- Source lineage is inferred from hashes and filename patterns only; unknown lineage remains `unknown`.",
        "- Near-duplicates are flagged for human review and are not automatically deleted.",
    ])
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
