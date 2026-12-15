"""Generate dataset-inventory.csv and quarantine.csv from a directory."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.duplicates import compute_image_hashes, find_duplicates
from food_vision.image_validation import validate_image_file
from food_vision.inventory import inspect_directory
from food_vision.labels import analyze_labels
from food_vision.reports import AuditRecord, write_inventory_csv, write_quarantine_csv


def run_manifest(input_dir: Path, output_dir: Path) -> tuple[list[AuditRecord], list]:
    summary = inspect_directory(input_dir)
    records: list[AuditRecord] = []
    valid_hashes = []

    for entry in summary.entries:
        fpath = input_dir / entry.relative_path
        val = validate_image_file(fpath, entry.relative_path)
        hashes = compute_image_hashes(fpath, entry.relative_path) if val.is_valid else None
        if hashes:
            valid_hashes.append(hashes)
        label = analyze_labels(entry.relative_path)
        records.append(AuditRecord(entry.relative_path, val, hashes, label))

    duplicates = find_duplicates(valid_hashes)
    write_inventory_csv(records, output_dir / "manifests" / "dataset-inventory.csv")
    write_quarantine_csv(records, duplicates, output_dir / "manifests" / "quarantine.csv")
    return records, duplicates


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate dataset inventory and quarantine manifests.")
    parser.add_argument("--input", required=True, help="Dataset root directory")
    parser.add_argument("--output-dir", default=".", help="Output base directory")
    args = parser.parse_args()

    records, duplicates = run_manifest(Path(args.input), Path(args.output_dir))
    print(f"Processed {len(records)} files; flagged {len(duplicates)} duplicate candidates.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
