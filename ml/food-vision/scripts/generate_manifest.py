"""Generate dataset-inventory.csv and quarantine.csv from a directory."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import yaml

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.duplicates import compute_image_hashes, find_duplicates
from food_vision.image_validation import validate_image_file
from food_vision.inventory import SUPPORTED_EXTENSIONS, inspect_directory
from food_vision.labels import analyze_labels
from food_vision.reports import AuditRecord, write_inventory_csv, write_quarantine_csv

DEFAULT_CONFIG_PATH = PACKAGE_ROOT / "configs" / "audit.yaml"


def load_audit_config(config_path: Path | None = None) -> dict[str, Any]:
    """Load audit configuration YAML, returning sensible defaults if absent."""
    path = config_path or DEFAULT_CONFIG_PATH
    if not path.exists():
        return {}
    with open(path, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    return data if isinstance(data, dict) else {}


def run_manifest(
    input_dir: Path,
    output_dir: Path,
    config_path: Path | None = None,
) -> tuple[list[AuditRecord], list]:
    cfg = load_audit_config(config_path)
    supported_exts = cfg.get("supported_extensions") or SUPPORTED_EXTENSIONS
    dup_cfg = cfg.get("duplicate_detection") or {}
    phash_size = int(dup_cfg.get("phash_size", 8))
    phash_threshold = int(dup_cfg.get("phash_hamming_threshold", 6))
    enable_near_dup = bool(dup_cfg.get("enable_near_duplicate_check", False))

    outputs_cfg = cfg.get("outputs") or {}
    inventory_rel = outputs_cfg.get("inventory_csv", "manifests/dataset-inventory.csv")
    quarantine_rel = outputs_cfg.get("quarantine_csv", "manifests/quarantine.csv")

    summary = inspect_directory(input_dir, supported_exts=supported_exts)
    records: list[AuditRecord] = []
    valid_hashes = []

    for entry in summary.entries:
        fpath = input_dir / entry.relative_path
        val = validate_image_file(fpath, entry.relative_path)
        hashes = (
            compute_image_hashes(fpath, entry.relative_path, phash_size=phash_size)
            if val.is_valid
            else None
        )
        if hashes:
            valid_hashes.append(hashes)
        label = analyze_labels(entry.relative_path)
        records.append(AuditRecord(entry.relative_path, val, hashes, label))

    duplicates = find_duplicates(
        valid_hashes,
        phash_threshold=phash_threshold,
        enable_near_duplicate=enable_near_dup,
    )
    write_inventory_csv(records, output_dir / inventory_rel)
    write_quarantine_csv(records, duplicates, output_dir / quarantine_rel)
    return records, duplicates


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate dataset inventory and quarantine manifests.")
    parser.add_argument("--input", required=True, help="Dataset root directory (read-only)")
    parser.add_argument(
        "--output-dir",
        default=str(PACKAGE_ROOT),
        help="Output base directory for manifests (defaults to ml/food-vision)",
    )
    parser.add_argument(
        "--config",
        default=str(DEFAULT_CONFIG_PATH),
        help="Path to audit YAML config (defaults to configs/audit.yaml)",
    )
    args = parser.parse_args()

    records, duplicates = run_manifest(
        Path(args.input),
        Path(args.output_dir),
        Path(args.config),
    )
    print(f"Processed {len(records)} files; flagged {len(duplicates)} duplicate candidates.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
