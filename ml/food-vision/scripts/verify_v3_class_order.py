"""Empirically verify the Food Vision V3 class index order on the validation split.

Background: ``best_checkpoint.pt`` stores ``classes = ['fresh', 'rotten', 'semi_fresh']``
while ``training_spec.CANONICAL_LABELS`` is ``('fresh', 'semi_fresh', 'rotten')``. This
script decides which order the trained head actually follows, with evidence instead of
assumption. The measured answer (see README "Phase 5C") is the checkpoint order, which is
what ``inference.V3_CLASS_ORDER`` and ``onnx_inference.V3_CLASS_ORDER`` now use.

This script answers that question with evidence instead of assumption:

1. one deterministic forward pass over the validation split (no augmentation, no shuffle),
2. the resulting top-1 indices are scored under *both* candidate mappings,
3. macro-F1, per-class metrics, confusion matrices, and disagreement counts are reported,
4. the better mapping is compared against ``best_validation_macro_f1`` from the checkpoint.

The original checkpoint is opened read-only and never modified. Output goes to a
separate reports directory.

Run (Colab or a machine with torch):

    python scripts/verify_v3_class_order.py

Dry check without torch (validates paths and the CSV only):

    python scripts/verify_v3_class_order.py --dry-run
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))

from food_vision.class_order_verification import (  # noqa: E402
    CANONICAL_ORDER,
    EXPECTED_VALIDATION_MACRO_F1,
    check_dataset_identity,
    compare_candidates,
    render_markdown,
)
from food_vision.training_spec import (  # noqa: E402
    CROP_SIZE,
    RESIZE_SIZE,
    TrainingConfig,
    build_class_mapping,
    check_images_exist,
    load_split,
    load_test_split,
    resolve_image_path,
    subset_per_class,
    write_json,
)

DEFAULT_CHECKPOINT = (
    "C:/Users/ASUS/FoodLoop-data/food-vision-models/v3-frozen-epoch3/best_checkpoint.pt"
)
DEFAULT_PREPARED_DIR = "C:/Users/ASUS/FoodLoop-data/AgriFreshNET-prepared-v2"
DEFAULT_IMAGE_ROOT = "C:/Users/ASUS/FoodLoop-data/AgriFreshNET/Processed Data"
DEFAULT_OUTPUT = PACKAGE_ROOT / "reports" / "v3-class-order-verification.md"

ALLOWED_SPLITS = ("val", "test")


def sha256_file(path: Path, chunk_size: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(chunk_size), b""):
            digest.update(chunk)
    return digest.hexdigest()


def git_commit() -> str:
    try:
        result = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(PACKAGE_ROOT),
            capture_output=True,
            text=True,
            timeout=10,
        )
        return result.stdout.strip() or "unknown"
    except Exception:  # pragma: no cover - git may be absent
        return "unknown"


def load_records(prepared_dir: Path, split: str, max_per_class: int | None):
    mapping = build_class_mapping()
    if split == "val":
        records = load_split(prepared_dir, "val", mapping)
    else:
        records = load_test_split(prepared_dir, mapping)
    return subset_per_class(records, max_per_class)


def read_checkpoint_metadata(path: Path) -> dict[str, Any]:
    """Read only the JSON-like metadata out of a torch zip archive, without torch.

    ``torch.save`` writes a zip containing ``<name>/data.pkl``. Unpickling it with an
    unprivileged unpickler that refuses every non-builtin class avoids executing any
    tensor reconstruction code, so this stays a read-only metadata peek.
    """
    import io
    import pickle
    import zipfile

    class _Refuse:
        def __init__(self, *args, **kwargs):
            pass

        def __setstate__(self, state):
            pass

    class _MetadataOnly(pickle.Unpickler):
        def find_class(self, module, name):
            if module in ("builtins", "collections", "collections.abc"):
                return super().find_class(module, name)
            return _Refuse

        def persistent_load(self, pid):
            return None

    try:
        with zipfile.ZipFile(path) as archive:
            entry = next((n for n in archive.namelist() if n.endswith("data.pkl")), None)
            if entry is None:
                return {}
            return _MetadataOnly(io.BytesIO(archive.read(entry))).load() or {}
    except Exception:  # pragma: no cover - malformed archive
        return {}


def split_sizes(prepared_dir: Path) -> dict[str, int]:
    """Row counts of the split CSVs present in ``prepared_dir`` (no image access)."""
    mapping = build_class_mapping()
    sizes: dict[str, int] = {}
    for name in ("train", "val"):
        try:
            sizes[name] = len(load_split(prepared_dir, name, mapping))
        except Exception:  # pragma: no cover - missing split is reported elsewhere
            continue
    return sizes


def checkpoint_classes(payload: dict[str, Any]) -> list[str] | None:
    raw = payload.get("classes")
    if isinstance(raw, (list, tuple)):
        return [str(value) for value in raw]
    config = payload.get("config")
    if isinstance(config, dict):
        nested = config.get("classes")
        if isinstance(nested, (list, tuple)):
            return [str(value) for value in nested]
    return None


def collect_logits(
    checkpoint: Path,
    records,
    image_root: Path,
    batch_size: int,
    device_name: str,
):
    """Run one deterministic forward pass and return (payload, transform, logits rows)."""
    try:
        import torch
        from PIL import Image
    except ModuleNotFoundError as exc:  # pragma: no cover - environment dependent
        raise SystemExit(
            "PyTorch is not installed in this interpreter.\n"
            "This verification needs torch. Run it in the Colab notebook, or install with:\n"
            "  pip install torch torchvision\n"
            f"Missing module: {exc.name}"
        ) from exc

    from food_vision.training import build_model, build_transforms, load_checkpoint

    config = TrainingConfig(
        image_size=CROP_SIZE,
        resize_size=RESIZE_SIZE,
        pretrained=False,
        freeze_backbone_epochs=0,
        num_workers=0,
        batch_size=batch_size,
        device="cpu",
    )

    model = build_model(config, num_classes=len(CANONICAL_ORDER))
    # Same loader inference.py uses, so this also proves the checkpoint loads that way.
    payload = load_checkpoint(checkpoint, model, map_location="cpu")

    recorded = payload.get("config") if isinstance(payload, dict) else None
    if isinstance(recorded, dict):
        recorded_config = TrainingConfig.from_dict(recorded)
        # Honour the recorded preprocessing so the transform matches training exactly.
        config.image_size = recorded_config.image_size
        config.resize_size = recorded_config.resize_size

    model.eval()
    _, eval_transform = build_transforms(config)

    device = torch.device(device_name)
    model.to(device)

    logits_rows: list[list[float]] = []
    with torch.no_grad():
        for start in range(0, len(records), batch_size):
            batch_records = records[start : start + batch_size]
            tensors = []
            for record in batch_records:
                with Image.open(resolve_image_path(image_root, record)) as handle:
                    tensors.append(eval_transform(handle.convert("RGB")))
            batch = torch.stack(tensors).to(device)
            logits = model(batch)
            logits_rows.extend(logits.detach().cpu().tolist())

    transform_description = (
        f"Resize({config.resize_size}) -> CenterCrop({config.image_size}) -> "
        "ToTensor -> Normalize(ImageNet)"
    )
    return payload, transform_description, logits_rows


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--checkpoint", default=DEFAULT_CHECKPOINT, help="Path to best_checkpoint.pt (read-only)")
    parser.add_argument("--prepared-dir", default=DEFAULT_PREPARED_DIR, help="Directory holding val.csv/test.csv")
    parser.add_argument("--image-root", default=DEFAULT_IMAGE_ROOT, help="Root directory of relative_path")
    parser.add_argument("--split", default="val", choices=ALLOWED_SPLITS, help="Split to evaluate (train is refused)")
    parser.add_argument("--max-per-class", type=int, default=None, help="Optional per-class cap for a quick run")
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--device", default="cpu", help="cpu (default) or cuda")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT), help="Markdown report path")
    parser.add_argument("--json", dest="json_path", default=None, help="Optional JSON report path")
    parser.add_argument("--dry-run", action="store_true", help="Validate inputs and exit without loading torch")
    parser.add_argument(
        "--allow-dataset-mismatch",
        action="store_true",
        help="Score even when the loaded split sizes disagree with the checkpoint's own record",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    checkpoint = Path(args.checkpoint)
    prepared_dir = Path(args.prepared_dir)
    image_root = Path(args.image_root)
    split_csv = prepared_dir / f"{args.split}.csv"
    output = Path(args.output)

    if not checkpoint.is_file():
        print(f"ERROR: checkpoint not found: {checkpoint}", file=sys.stderr)
        return 2
    if not split_csv.is_file():
        print(f"ERROR: split CSV not found: {split_csv}", file=sys.stderr)
        return 2
    if output.resolve() == checkpoint.resolve():
        print("ERROR: refusing to write the report over the checkpoint", file=sys.stderr)
        return 2

    records = load_records(prepared_dir, args.split, args.max_per_class)
    existence = check_images_exist(records, image_root, max_checks=None)
    print(f"Loaded {len(records)} records from {split_csv}")
    print(f"Image existence check: {json.dumps(existence)}")
    if existence["missing_count"]:
        print("ERROR: missing images; refusing to score a partial split", file=sys.stderr)
        return 2

    if args.dry_run:
        print("Dry run only: inputs validated, torch not loaded, nothing scored.")
        return 0

    metadata = read_checkpoint_metadata(checkpoint)
    recorded_config = metadata.get("config") if isinstance(metadata.get("config"), dict) else {}
    identity = check_dataset_identity(recorded_config, split_sizes(prepared_dir))
    if not identity["matches"]:
        print("WARNING: dataset mismatch between the checkpoint and the loaded split:", file=sys.stderr)
        for mismatch in identity["mismatches"]:
            print(f"  - {mismatch}", file=sys.stderr)
        if not args.allow_dataset_mismatch:
            print(
                "Refusing to score: these metrics would not be comparable to the "
                "checkpoint's own best_validation_macro_f1.\n"
                "Re-run with the prepared directory the model was trained on, or pass "
                "--allow-dataset-mismatch to force a diagnostic-only comparison.",
                file=sys.stderr,
            )
            return 3

    payload, transform_description, logits_rows = collect_logits(
        checkpoint=checkpoint,
        records=records,
        image_root=image_root,
        batch_size=args.batch_size,
        device_name=args.device,
    )

    classes = checkpoint_classes(payload)
    recorded_f1 = payload.get("best_validation_macro_f1")
    expected = (
        float(recorded_f1)
        if isinstance(recorded_f1, (int, float))
        else EXPECTED_VALIDATION_MACRO_F1
    )

    comparison = compare_candidates(
        y_true=[record.label for record in records],
        logits_rows=logits_rows,
        checkpoint_classes=classes,
        expected_macro_f1=expected,
    )

    import torch
    import torchvision

    from food_vision.inference import V3_CLASS_ORDER, resolve_v3_class_order

    report: dict[str, Any] = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "inputs": {
            "checkpoint_path": str(checkpoint),
            "checkpoint_sha256": sha256_file(checkpoint),
            "checkpoint_classes": classes,
            "checkpoint_epoch": payload.get("epoch"),
            "split": args.split,
            "split_csv_path": str(split_csv),
            "split_csv_sha256": sha256_file(split_csv),
            "image_root": str(image_root),
            "num_images": len(records),
            "max_per_class": args.max_per_class,
            "eval_transform": transform_description,
            "inference_v3_class_order": list(V3_CLASS_ORDER),
            "inference_resolved_order": list(resolve_v3_class_order(payload)),
        },
        "dataset_identity": identity,
        "environment": {
            "torch": torch.__version__,
            "torchvision": torchvision.__version__,
            "python": sys.version.split()[0],
            "device": args.device,
            "git_commit": git_commit(),
        },
    }
    report.update(comparison)

    json_path = Path(args.json_path) if args.json_path else output.with_suffix(".json")
    write_json(json_path, report)

    markdown = render_markdown(report)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(markdown, encoding="utf-8")

    print()
    print(markdown)
    print(f"Markdown report: {output}")
    print(f"JSON report:     {json_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
