"""Lazy-loading MobileNetV3-Small transfer-learning baseline.

PyTorch is imported **inside** functions so this module can be imported (and its
pure helper functions tested) on a machine without torch installed. The small,
torch-free parts live in :mod:`food_vision.training_spec`.

The test split is never used here; only ``train`` and ``val`` are loaded.
"""

from __future__ import annotations

import json
import random
from pathlib import Path

from .training_spec import (
    CANONICAL_LABELS,
    IMAGE_MEAN,
    IMAGE_STD,
    SplitRecord,
    TrainingConfig,
    build_metadata,
    check_images_exist,
    check_split_isolation,
    class_distribution,
    compute_metrics,
    load_train_val,
    resolve_image_path,
    subset_per_class,
    write_json,
)

__all__ = [
    "SplitRecord",
    "TrainingConfig",
    "build_transforms",
    "build_model",
    "build_dataloaders",
    "build_eval_loader",
    "class_distribution",
    "compute_metrics",
    "load_train_val",
    "make_dataset_class",
    "require_torch",
    "resolve_device",
    "run_training",
    "set_seed",
    "train_one_epoch",
    "evaluate",
    "save_checkpoint",
    "load_checkpoint",
]


def require_torch():
    """Import torch/torchvision or raise a clear, actionable error."""
    try:
        import torch
        import torchvision
    except ModuleNotFoundError as exc:  # pragma: no cover - depends on environment
        raise ModuleNotFoundError(
            "PyTorch is required for training and is intentionally NOT installed on the "
            "local FoodLoop laptop. Run this in Google Colab: "
            "`pip install torch torchvision` then re-run."
        ) from exc
    return torch, torchvision


def resolve_device(requested: str = "auto"):
    torch, _ = require_torch()
    if requested == "auto":
        return torch.device("cuda" if torch.cuda.is_available() else "cpu")
    return torch.device(requested)


def set_seed(seed: int) -> None:
    torch, _ = require_torch()
    random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def build_transforms(config: TrainingConfig):
    """Augmentation for train only; deterministic resize/crop/normalise for validation."""
    _, torchvision = require_torch()
    from torchvision import transforms

    normalize = transforms.Normalize(mean=list(IMAGE_MEAN), std=list(IMAGE_STD))
    train_tf = transforms.Compose(
        [
            transforms.RandomResizedCrop(config.image_size, scale=(0.7, 1.0)),
            transforms.RandomHorizontalFlip(p=0.5),
            transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.2),
            transforms.ToTensor(),
            normalize,
        ]
    )
    eval_tf = transforms.Compose(
        [
            transforms.Resize(config.resize_size),
            transforms.CenterCrop(config.image_size),
            transforms.ToTensor(),
            normalize,
        ]
    )
    return train_tf, eval_tf


def make_dataset_class():
    """Create the lazy image Dataset class (torch imported at call time)."""
    torch, _ = require_torch()
    from PIL import Image
    from torch.utils.data import Dataset

    class FoodFreshnessDataset(Dataset):
        """Opens one image per ``__getitem__``; never preloads the dataset into RAM."""

        def __init__(self, records: list[SplitRecord], image_root: Path, transform=None):
            self.records = list(records)
            self.image_root = Path(image_root)
            self.transform = transform

        def __len__(self) -> int:
            return len(self.records)

        def __getitem__(self, index: int):
            record = self.records[index]
            path = resolve_image_path(self.image_root, record)
            with Image.open(path) as img:
                image = img.convert("RGB")
                if self.transform is not None:
                    image = self.transform(image)
            return image, record.label_index

    return FoodFreshnessDataset


def build_model(config: TrainingConfig, num_classes: int = len(CANONICAL_LABELS)):
    torch, torchvision = require_torch()
    from torch import nn

    if config.architecture != "mobilenet_v3_small":
        raise ValueError(f"Unsupported architecture: {config.architecture}")

    weights = torchvision.models.MobileNet_V3_Small_Weights.IMAGENET1K_V1 if config.pretrained else None
    model = torchvision.models.mobilenet_v3_small(weights=weights)
    in_features = model.classifier[-1].in_features
    model.classifier[-1] = nn.Linear(in_features, num_classes)

    if config.freeze_backbone_epochs > 0:
        _set_backbone_grad(model, False)
    return model


def _set_backbone_grad(model, enabled: bool) -> None:
    for name, param in model.named_parameters():
        if name.startswith("classifier"):
            param.requires_grad = True
        else:
            param.requires_grad = enabled


def build_dataloaders(config: TrainingConfig, train_records, val_records, image_root: Path):
    torch, _ = require_torch()
    from torch.utils.data import DataLoader

    train_tf, eval_tf = build_transforms(config)
    DatasetClass = make_dataset_class()
    train_ds = DatasetClass(train_records, image_root, transform=train_tf)
    val_ds = DatasetClass(val_records, image_root, transform=eval_tf)

    generator = torch.Generator()
    generator.manual_seed(config.seed)

    train_loader = DataLoader(
        train_ds,
        batch_size=config.batch_size,
        shuffle=True,
        num_workers=config.num_workers,
        pin_memory=torch.cuda.is_available(),
        drop_last=False,
        generator=generator,
    )
    val_loader = DataLoader(
        val_ds,
        batch_size=config.batch_size,
        shuffle=False,  # deterministic validation order
        num_workers=config.num_workers,
        pin_memory=torch.cuda.is_available(),
        drop_last=False,
    )
    return train_loader, val_loader


def build_eval_loader(config: TrainingConfig, records, image_root: Path):
    """Deterministic, non-shuffled loader for evaluation (validation or the frozen test set)."""
    torch, _ = require_torch()
    from torch.utils.data import DataLoader

    _, eval_tf = build_transforms(config)
    DatasetClass = make_dataset_class()
    dataset = DatasetClass(records, image_root, transform=eval_tf)
    return DataLoader(
        dataset,
        batch_size=config.batch_size,
        shuffle=False,
        num_workers=config.num_workers,
        pin_memory=torch.cuda.is_available(),
        drop_last=False,
    )


def train_one_epoch(model, loader, criterion, optimizer, device) -> dict:
    torch, _ = require_torch()
    model.train()
    running_loss = 0.0
    correct = 0
    total = 0
    for images, targets in loader:
        images = images.to(device, non_blocking=True)
        targets = targets.to(device, non_blocking=True)
        optimizer.zero_grad(set_to_none=True)
        logits = model(images)
        loss = criterion(logits, targets)
        loss.backward()
        optimizer.step()
        running_loss += loss.item() * images.size(0)
        correct += (logits.argmax(dim=1) == targets).sum().item()
        total += images.size(0)
    return {
        "loss": round(running_loss / max(total, 1), 6),
        "accuracy": round(correct / max(total, 1), 6),
        "num_samples": total,
    }


def evaluate(model, loader, criterion, device) -> tuple[dict, list[int], list[int]]:
    torch, _ = require_torch()
    model.eval()
    running_loss = 0.0
    total = 0
    y_true: list[int] = []
    y_pred: list[int] = []
    with torch.no_grad():
        for images, targets in loader:
            images = images.to(device, non_blocking=True)
            targets = targets.to(device, non_blocking=True)
            logits = model(images)
            loss = criterion(logits, targets)
            running_loss += loss.item() * images.size(0)
            predictions = logits.argmax(dim=1)
            y_true.extend(targets.tolist())
            y_pred.extend(predictions.tolist())
            total += images.size(0)
    summary = {"loss": round(running_loss / max(total, 1), 6), "num_samples": total}
    return summary, y_true, y_pred


def metrics_from_indices(y_true: list[int], y_pred: list[int], labels=CANONICAL_LABELS) -> dict:
    names = list(labels)
    return compute_metrics([names[i] for i in y_true], [names[i] for i in y_pred], tuple(names))


def save_checkpoint(path: Path, model, optimizer, epoch: int, config: TrainingConfig, history: list[dict]) -> Path:
    torch, _ = require_torch()
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "epoch": epoch,
            "model_state_dict": model.state_dict(),
            "optimizer_state_dict": optimizer.state_dict() if optimizer is not None else None,
            "config": config.to_dict(),
            "history": history,
        },
        path,
    )
    return path


def load_checkpoint(path: Path, model, optimizer=None, map_location="cpu") -> dict:
    torch, _ = require_torch()
    payload = torch.load(Path(path), map_location=map_location)
    model.load_state_dict(payload["model_state_dict"])
    if optimizer is not None and payload.get("optimizer_state_dict"):
        optimizer.load_state_dict(payload["optimizer_state_dict"])
    return payload


def run_training(
    config: TrainingConfig,
    prepared_dir: Path,
    image_root: Path,
    run_dir: Path,
    resume_from: Path | None = None,
    max_train_batches: int | None = None,
    max_val_batches: int | None = None,
) -> dict:
    """Run the baseline loop and persist checkpoint, history, config, and metadata.

    ``max_train_batches``/``max_val_batches`` exist only for CPU smoke tests; they do not
    touch the test split.
    """
    torch, _ = require_torch()
    from torch import nn

    config.validate()
    set_seed(config.seed)
    device = resolve_device(config.device)

    class_mapping = {label: i for i, label in enumerate(CANONICAL_LABELS)}
    train_records, val_records = load_train_val(prepared_dir, class_mapping)
    train_records = subset_per_class(train_records, config.max_samples_per_class)
    val_records = subset_per_class(val_records, config.max_samples_per_class)

    isolation = check_split_isolation(train_records, val_records)
    if isolation["path_overlap_count"] or isolation["group_overlap_count"]:
        raise RuntimeError(f"train/val leakage detected: {isolation}")

    existence = check_images_exist(train_records + val_records, image_root)

    run_dir = Path(run_dir)
    checkpoint_dir = run_dir / config.checkpoint_dir
    checkpoint_dir.mkdir(parents=True, exist_ok=True)
    write_json(run_dir / "config.json", config.to_dict())

    model = build_model(config).to(device)
    train_loader, val_loader = build_dataloaders(config, train_records, val_records, image_root)
    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.AdamW(
        [p for p in model.parameters() if p.requires_grad],
        lr=config.learning_rate,
        weight_decay=config.weight_decay,
    )

    history: list[dict] = []
    start_epoch = 1
    if resume_from is not None:
        payload = load_checkpoint(resume_from, model, optimizer, map_location=device)
        start_epoch = int(payload.get("epoch", 0)) + 1
        history = list(payload.get("history", []))

    best_val_acc = -1.0
    best_metrics: dict = {}
    best_path = checkpoint_dir / "best.pt"

    for epoch in range(start_epoch, config.epochs + 1):
        if config.freeze_backbone_epochs and epoch == config.freeze_backbone_epochs + 1:
            _set_backbone_grad(model, True)
            optimizer = torch.optim.AdamW(
                model.parameters(), lr=config.learning_rate, weight_decay=config.weight_decay
            )

        train_stats = train_one_epoch(
            model, _limited(train_loader, max_train_batches), criterion, optimizer, device
        )
        val_stats, y_true, y_pred = evaluate(
            model, _limited(val_loader, max_val_batches), criterion, device
        )
        val_metrics = metrics_from_indices(y_true, y_pred)
        entry = {
            "epoch": epoch,
            "train": train_stats,
            "val": val_stats,
            "val_metrics": val_metrics,
            "learning_rate": optimizer.param_groups[0]["lr"],
        }
        history.append(entry)
        write_json(run_dir / "history.json", {"history": history})

        if val_metrics["accuracy"] > best_val_acc:
            best_val_acc = val_metrics["accuracy"]
            best_metrics = val_metrics
            save_checkpoint(best_path, model, optimizer, epoch, config, history)

        save_checkpoint(checkpoint_dir / "last.pt", model, optimizer, epoch, config, history)
        print(
            f"epoch {epoch}/{config.epochs} "
            f"train_loss={train_stats['loss']:.4f} train_acc={train_stats['accuracy']:.4f} "
            f"val_loss={val_stats['loss']:.4f} val_acc={val_metrics['accuracy']:.4f} "
            f"val_macro_f1={val_metrics['macro_f1']:.4f}"
        )

    metadata = build_metadata(
        config,
        best_metrics,
        best_path,
        split_sizes={
            "train": len(train_records),
            "val": len(val_records),
            "train_per_class": class_distribution(train_records),
            "val_per_class": class_distribution(val_records),
        },
        environment={
            "device": str(device),
            "torch": torch.__version__,
            "cuda_available": torch.cuda.is_available(),
            "python": __import__("sys").version.split()[0],
        },
        status="trained",
        notes=f"image_existence_check={json.dumps(existence)}",
    )
    metadata.write(run_dir / "model-metadata.json")

    return {
        "run_dir": str(run_dir),
        "device": str(device),
        "best_checkpoint": str(best_path),
        "best_val_accuracy": best_val_acc,
        "best_val_metrics": best_metrics,
        "history": history,
        "isolation": isolation,
        "image_existence": existence,
    }


def _limited(loader, max_batches: int | None):
    """Yield at most ``max_batches`` batches (smoke tests only)."""
    if max_batches is None:
        return loader
    return _BatchLimiter(loader, max_batches)


class _BatchLimiter:
    def __init__(self, loader, max_batches: int):
        self.loader = loader
        self.max_batches = max_batches

    def __iter__(self):
        for index, batch in enumerate(self.loader):
            if index >= self.max_batches:
                return
            yield batch

    def __len__(self) -> int:
        return min(len(self.loader), self.max_batches)
