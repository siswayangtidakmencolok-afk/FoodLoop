hhhh"""Run full dataset audit: manifests, class distribution, and markdown report."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from food_vision.reports import write_audit_report_md, write_class_distribution_csv
from generate_manifest import DEFAULT_CONFIG_PATH, load_audit_config, run_manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Run full FoodLoop Food Vision dataset audit.")
    parser.add_argument("--input", required=True, help="Dataset root directory (read-only)")
    parser.add_argument(
        "--output-dir",
        default=str(PACKAGE_ROOT),
        help="Output base directory for manifests and reports (defaults to ml/food-vision)",
    )
    parser.add_argument(
        "--config",
        default=str(DEFAULT_CONFIG_PATH),
        help="Path to audit YAML config (defaults to configs/audit.yaml)",
    )
    args = parser.parse_args()

    input_dir = Path(args.input)
    output_dir = Path(args.output_dir)
    config_path = Path(args.config)

    cfg = load_audit_config(config_path)
    outputs_cfg = cfg.get("outputs") or {}
    class_dist_rel = outputs_cfg.get("class_distribution_csv", "reports/class-distribution.csv")
    audit_report_rel = outputs_cfg.get("audit_report_md", "reports/dataset-audit.md")

    records, duplicates = run_manifest(input_dir, output_dir, config_path)
    write_class_distribution_csv(records, output_dir / class_dist_rel)
    write_audit_report_md(str(input_dir), records, duplicates, output_dir / audit_report_rel)

    print(f"Audit complete: {len(records)} files inspected.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
