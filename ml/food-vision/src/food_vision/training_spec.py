"""Torch-free training specification: split loading, class mapping, metrics, metadata.

This module deliberately has **no** PyTorch dependency so that split validation,
class mapping, and metric computation can be unit-tested on a CPU-only laptop.
The actual image/model code lives in ``food_vision.training``.
"""

from __future__ import annotations

import csv
import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path

CANONICAL_LABELS: tuple[str, ...] = ("fresh", "semi_fresh", "rotten")
TRAINING_SPLITS: tuple[str, ...] = ("train", "val")
TEST_SPLIT: str = "test"

# Preprocessing documented by torchvision for ImageNet-pretrained weights.
RESIZE_SIZE = 256
CROP_SIZE = 224
IMAGE_MEAN: tuple[float, float, float] = (0.485, 0.456, 0.406)
IMAGE_STD: tuple[float, float, float] = (0.229, 0.224, 0.225)

REQUIRED_COLUMNS: tuple[str, ...] = ("relative_path", "normalized_label")


class SplitError(ValueError):
    """Raised when a split CSV cannot be used for training."""


@dataclass(frozen=True)
class SplitRecord:
    relative_path: str
    label: str
    label_index: int
    source_group_id: str = "unknown"


@dataclass
class TrainingConfig:
    """Small, serialisable description of one training run."""

    architecture: str = "mobilenet_v3_small"
    model_version: str = "mobilenetv3_small-agrifreshnet-baseline-v1"
    dataset_version: str = "AgriFreshNET-prepared-v2"
    run_name: str = "baseline"
    seed: int = 1337
    epochs: int = 8
    batch_size: int = 32
    learning_rate: float = 1e-3
    weight_decay: float = 1e-4
    image_size: int = CROP_SIZE
    resize_size: int = RESIZE_SIZE
    num_workers: int = 2
    freeze_backbone_epochs: int = 1
    pretrained: bool = True
    device: str = "auto"
    # Smoke / subset mode: keep at most N records per class per split.
    max_samples_per_class: int | None = None
    output_dir: str = "runs"
    checkpoint_dir: str = "checkpoints"

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> "TrainingConfig":
        known = {f for f in cls.__dataclass_fields__}
        return cls(**{k: v for k, v in (data or {}).items() if k in known})

    def validate(self) -> None:
        if self.epochs < 1:
            raise ValueError("epochs must be >= 1")
        if self.batch_size < 1:
            raise ValueError("batch_size must be >= 1")
        if self.image_size < 32:
            raise ValueError("image_size must be >= 32")
        if self.resize_size < self.image_size:
            raise ValueError("resize_size must be >= image_size")
        if self.learning_rate <= 0:
            raise ValueError("learning_rate must be > 0")
        if self.num_workers < 0:
            raise ValueError("num_workers must be >= 0")
        if self.max_samples_per_class is not None and self.max_samples_per_class < 1:
            raise ValueError("max_samples_per_class must be >= 1 when set")


def build_class_mapping(labels: tuple[str, ...] = CANONICAL_LABELS) -> dict[str, int]:
    """Stable label -> index mapping; index order follows ``CANONICAL_LABELS``."""
    return {label: index for index, label in enumerate(labels)}


def _read_rows(csv_path: Path) -> list[dict[str, str]]:
    if not csv_path.is_file():
        raise SplitError(f"Split CSV not found: {csv_path}")
    with open(csv_path, "r", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        missing = [c for c in REQUIRED_COLUMNS if c not in (reader.fieldnames or [])]
        if missing:
            raise SplitError(f"{csv_path.name} is missing required column(s): {missing}")
        return list(reader)


def _to_records(rows: list[dict[str, str]], class_mapping: dict[str, int], split_name: str) -> list[SplitRecord]:
    records: list[SplitRecord] = []
    for row in rows:
        label = (row.get("normalized_label") or "").strip()
        if label not in class_mapping:
            raise SplitError(f"{split_name}: unsupported label {label!r}")
        rel = (row.get("relative_path") or "").strip().replace("\\", "/")
        if not rel:
            raise SplitError(f"{split_name}: empty relative_path")
        records.append(
            SplitRecord(
                relative_path=rel,
                label=label,
                label_index=class_mapping[label],
                source_group_id=(row.get("source_group_id") or "unknown").strip() or "unknown",
            )
        )
    if not records:
        raise SplitError(f"{split_name}: no usable rows")
    return records


def load_split(
    prepared_dir: Path,
    split_name: str,
    class_mapping: dict[str, int] | None = None,
) -> list[SplitRecord]:
    """Load ``train`` or ``val`` only. The independent test split is never loaded here."""
    if split_name not in TRAINING_SPLITS:
        raise SplitError(
            f"Split {split_name!r} is not available to the training pipeline; "
            f"allowed: {TRAINING_SPLITS}. The test split is reserved for final evaluation."
        )
    mapping = class_mapping or build_class_mapping()
    rows = _read_rows(Path(prepared_dir) / f"{split_name}.csv")
    return _to_records(rows, mapping, split_name)


def load_train_val(
    prepared_dir: Path,
    class_mapping: dict[str, int] | None = None,
) -> tuple[list[SplitRecord], list[SplitRecord]]:
    mapping = class_mapping or build_class_mapping()
    return (
        load_split(prepared_dir, "train", mapping),
        load_split(prepared_dir, "val", mapping),
    )


def load_test_split(
    prepared_dir: Path,
    class_mapping: dict[str, int] | None = None,
) -> list[SplitRecord]:
    """Load the held-out test split. Only for the final evaluation after freezing config."""
    mapping = class_mapping or build_class_mapping()
    rows = _read_rows(Path(prepared_dir) / f"{TEST_SPLIT}.csv")
    return _to_records(rows, mapping, TEST_SPLIT)


def subset_per_class(records: list[SplitRecord], max_per_class: int | None) -> list[SplitRecord]:
    """Deterministically keep the first ``max_per_class`` records of each class (smoke runs)."""
    if max_per_class is None:
        return list(records)
    counts: dict[str, int] = {}
    kept: list[SplitRecord] = []
    for record in records:
        count = counts.get(record.label, 0)
        if count >= max_per_class:
            continue
        counts[record.label] = count + 1
        kept.append(record)
    return kept


def resolve_image_path(image_root: Path, record: SplitRecord) -> Path:
    return Path(image_root) / record.relative_path


def check_images_exist(
    records: list[SplitRecord],
    image_root: Path,
    max_checks: int | None = 20,
) -> dict:
    """Confirm that image files are resolvable under ``image_root``."""
    missing: list[str] = []
    checked = 0
    for record in records:
        if max_checks is not None and checked >= max_checks:
            break
        checked += 1
        if not resolve_image_path(image_root, record).is_file():
            missing.append(record.relative_path)
    return {"checked": checked, "missing_count": len(missing), "missing_sample": missing[:5]}


def check_split_isolation(train: list[SplitRecord], val: list[SplitRecord]) -> dict:
    """Assert the prepared v2 guarantee: no shared path, group, or duplicate-free leak."""
    train_paths = {r.relative_path for r in train}
    val_paths = {r.relative_path for r in val}
    train_groups = {r.source_group_id for r in train}
    val_groups = {r.source_group_id for r in val}
    return {
        "path_overlap_count": len(train_paths & val_paths),
        "group_overlap_count": len(train_groups & val_groups),
        "train_total": len(train),
        "val_total": len(val),
    }


def class_distribution(records: list[SplitRecord], labels: tuple[str, ...] = CANONICAL_LABELS) -> dict[str, int]:
    counts = {label: 0 for label in labels}
    for record in records:
        counts[record.label] += 1
    return counts


def compute_metrics(
    y_true: list[str],
    y_pred: list[str],
    labels: tuple[str, ...] = CANONICAL_LABELS,
) -> dict:
    """Accuracy, macro precision/recall/F1, per-class F1, and the confusion matrix."""
    if len(y_true) != len(y_pred):
        raise ValueError("y_true and y_pred must have the same length")
    if not y_true:
        raise ValueError("cannot compute metrics on an empty prediction set")

    index = {label: i for i, label in enumerate(labels)}
    matrix = [[0 for _ in labels] for _ in labels]
    for truth, pred in zip(y_true, y_pred):
        if truth not in index:
            raise ValueError(f"unknown ground-truth label {truth!r}")
        if pred not in index:
            raise ValueError(f"unknown predicted label {pred!r}")
        matrix[index[truth]][index[pred]] += 1

    size = len(labels)
    per_class: dict[str, dict[str, float]] = {}
    precisions: list[float] = []
    recalls: list[float] = []
    f1_scores: list[float] = []
    for i, label in enumerate(labels):
        tp = matrix[i][i]
        fp = sum(matrix[r][i] for r in range(size) if r != i)
        fn = sum(matrix[i][c] for c in range(size) if c != i)
        support = sum(matrix[i])
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        per_class[label] = {
            "precision": round(precision, 6),
            "recall": round(recall, 6),
            "f1": round(f1, 6),
            "support": support,
        }
        precisions.append(precision)
        recalls.append(recall)
        f1_scores.append(f1)

    correct = sum(matrix[i][i] for i in range(size))
    return {
        "num_samples": len(y_true),
        "accuracy": round(correct / len(y_true), 6),
        "macro_precision": round(sum(precisions) / size, 6),
        "macro_recall": round(sum(recalls) / size, 6),
        "macro_f1": round(sum(f1_scores) / size, 6),
        "per_class": per_class,
        "labels": list(labels),
        "confusion_matrix": matrix,
    }


@dataclass
class ModelMetadata:
    """Reproducible model versioning record written next to the checkpoint."""

    architecture: str
    model_version: str
    dataset_version: str
    class_mapping: dict[str, int]
    preprocessing: dict
    training_seed: int
    hyperparameters: dict
    training_date: str
    checkpoint_location: str
    validation_metrics: dict
    status: str
    notes: str = ""
    split_sizes: dict = field(default_factory=dict)
    environment: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)

    def write(self, path: Path) -> Path:
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(self.to_dict(), indent=2), encoding="utf-8")
        return path


def build_metadata(
    config: TrainingConfig,
    validation_metrics: dict,
    checkpoint_path: Path,
    split_sizes: dict | None = None,
    environment: dict | None = None,
    status: str = "trained",
    notes: str = "",
) -> ModelMetadata:
    """Build the versioning record for an actual training run."""
    return ModelMetadata(
        architecture=config.architecture,
        model_version=config.model_version,
        dataset_version=config.dataset_version,
        class_mapping=build_class_mapping(),
        preprocessing={
            "train": [
                f"RandomResizedCrop({config.image_size}, scale=(0.7, 1.0))",
                "RandomHorizontalFlip(p=0.5)",
                "ColorJitter(brightness=0.2, contrast=0.2, saturation=0.2)",
                "ToTensor",
                f"Normalize(mean={list(IMAGE_MEAN)}, std={list(IMAGE_STD)})",
            ],
            "eval": [
                f"Resize({config.resize_size})",
                f"CenterCrop({config.image_size})",
                "ToTensor",
                f"Normalize(mean={list(IMAGE_MEAN)}, std={list(IMAGE_STD)})",
            ],
            "weights": "MobileNet_V3_Small_Weights.IMAGENET1K_V1",
        },
        training_seed=config.seed,
        hyperparameters={
            "epochs": config.epochs,
            "batch_size": config.batch_size,
            "learning_rate": config.learning_rate,
            "weight_decay": config.weight_decay,
            "image_size": config.image_size,
            "num_workers": config.num_workers,
            "freeze_backbone_epochs": config.freeze_backbone_epochs,
            "pretrained": config.pretrained,
            "max_samples_per_class": config.max_samples_per_class,
        },
        training_date=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        checkpoint_location=str(checkpoint_path),
        validation_metrics=validation_metrics,
        split_sizes=split_sizes or {},
        environment=environment or {},
        status=status,
        notes=notes,
    )


def write_json(path: Path, payload: dict) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return path
