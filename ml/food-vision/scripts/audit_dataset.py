"""Run full dataset audit: manifests, class distribution, and markdown report."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.reports import write_audit_report_md, write_class_distribution_csv
from generate_manifest import run_manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Run full FoodLoop Food Vision dataset audit.")
    parser.add_argument("--input", required=True, help="Dataset root directory")
    parser.add_argument("--output-dir", default=".", help="Output base directory")
    args = parser.parse_args()

    input_dir = Path(args.input)
    output_dir = Path(args.output_dir)

    records, duplicates = run_manifest(input_dir, output_dir)
    write_class_distribution_csv(records, output_dir / "reports" / "class-distribution.csv")
    write_audit_report_md(str(input_dir), records, duplicates, output_dir / "reports" / "dataset-audit.md")

    print(f"Audit complete: {len(records)} files inspected.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
