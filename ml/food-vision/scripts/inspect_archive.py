"""Inspect a ZIP archive or directory without loading file contents into memory."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.inventory import inspect_directory, inspect_zip


def main() -> int:
    parser = argparse.ArgumentParser(description="Inspect a dataset ZIP archive or directory.")
    parser.add_argument("--input", required=True, help="Path to ZIP archive or directory")
    args = parser.parse_args()

    target = Path(args.input)
    if target.is_file() and target.suffix.lower() == ".zip":
        summary = inspect_zip(target)
    elif target.is_dir():
        summary = inspect_directory(target)
    else:
        print(f"Error: {target} is not a valid directory or .zip file.", file=sys.stderr)
        return 1

    output = {
        "source_path": summary.source_path,
        "source_type": summary.source_type,
        "total_files": summary.total_files,
        "total_bytes": summary.total_bytes,
        "extension_counts": summary.extension_counts,
        "top_directories": summary.top_directories,
        "unexpected_files_count": len(summary.unexpected_files),
        "unsafe_entries_count": len(summary.unsafe_entries),
    }
    print(json.dumps(output, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
