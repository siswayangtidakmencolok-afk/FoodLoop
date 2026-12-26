"""Tests for the torch-free training spec: splits, class mapping, metrics, metadata."""

import csv
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from food_vision.training_spec import (
    CANONICAL_LABELS,
    SplitError,
    TrainingConfig,
    build_class_mapping,
    build_metadata,
    check_images_exist,
    check_split_isolation,
    class_distribution,
    compute_metrics,
    load_split,
    load_test_split,
    load_train_val,
    subset_per_class,
)

COLUMNS = [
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


def write_split(path: Path, rows: list[tuple[str, str, str]]) -> Path:
    with open(path, "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        for rel, label, group in rows:
            writer.writerow(
                {
                    "relative_path": rel,
                    "folder_name": rel.split("/")[0],
                    "normalized_label": label,
                    "sha256": "0" * 64,
                    "is_valid": "True",
                    "source_group_id": group,
                    "lineage_evidence": "directory",
                    "split_eligible": "True",
                    "quarantine_reason": "",
                }
            )
    return path


@pytest.fixture
def prepared_dir(tmp_path: Path) -> Path:
    write_split(
        tmp_path / "train.csv",
        [("Fresh/a1.jpg", "fresh", "g1"), ("Semi/c1.jpg", "semi_fresh", "g2"), ("Rotten/d1.jpg", "rotten", "g3")],
    )
    write_split(
        tmp_path / "val.csv",
        [("Fresh/a2.jpg", "fresh", "g4"), ("Rotten/d2.jpg", "rotten", "g5")],
    )
    write_split(tmp_path / "test.csv", [("Fresh/a3.jpg", "fresh", "g6")])
    return tmp_path


def test_class_mapping_is_canonical_and_stable():
    mapping = build_class_mapping()
    assert mapping == {"fresh": 0, "semi_fresh": 1, "rotten": 2}
    assert tuple(mapping) == CANONICAL_LABELS


def test_load_train_val_maps_labels(prepared_dir: Path):
    train, val = load_train_val(prepared_dir)
    assert [r.label_index for r in train] == [0, 1, 2]
    assert len(val) == 2
    assert class_distribution(train) == {"fresh": 1, "semi_fresh": 1, "rotten": 1}
    assert class_distribution(val) == {"fresh": 1, "semi_fresh": 0, "rotten": 1}


def test_training_loader_refuses_test_split(prepared_dir: Path):
    with pytest.raises(SplitError, match="reserved for final evaluation"):
        load_split(prepared_dir, "test")
    assert len(load_test_split(prepared_dir)) == 1


def test_missing_column_is_rejected(tmp_path: Path):
    path = tmp_path / "train.csv"
    path.write_text("relative_path,label\nFresh/a.jpg,fresh\n", encoding="utf-8")
    with pytest.raises(SplitError, match="missing required column"):
        load_split(tmp_path, "train")


def test_unknown_label_is_rejected(tmp_path: Path):
    write_split(tmp_path / "train.csv", [("Fresh/a.jpg", "moldy", "g1")])
    with pytest.raises(SplitError, match="unsupported label"):
        load_split(tmp_path, "train")


def test_split_isolation_detects_leaks(prepared_dir: Path):
    train, val = load_train_val(prepared_dir)
    clean = check_split_isolation(train, val)
    assert clean["path_overlap_count"] == 0
    assert clean["group_overlap_count"] == 0

    leaked = check_split_isolation(train, train[:1])
    assert leaked["path_overlap_count"] == 1
    assert leaked["group_overlap_count"] == 1


def test_subset_per_class_is_deterministic(prepared_dir: Path):
    train, _ = load_train_val(prepared_dir)
    subset = subset_per_class(train * 4, 2)
    assert len(subset) == 6
    assert subset == subset_per_class(train * 4, 2)
    assert subset_per_class(train, None) == train


def test_check_images_exist_reports_missing(tmp_path: Path):
    prepared = tmp_path / "prepared"
    prepared.mkdir()
    (tmp_path / "images" / "Fresh").mkdir(parents=True)
    (tmp_path / "images" / "Fresh" / "a1.jpg").write_bytes(b"x")
    write_split(prepared / "train.csv", [("Fresh/a1.jpg", "fresh", "g1"), ("Fresh/missing.jpg", "fresh", "g2")])

    records = load_split(prepared, "train")
    result = check_images_exist(records, tmp_path / "images")
    assert result["checked"] == 2
    assert result["missing_count"] == 1
    assert result["missing_sample"] == ["Fresh/missing.jpg"]


def test_compute_metrics_values():
    metrics = compute_metrics(
        ["fresh", "fresh", "rotten", "semi_fresh"],
        ["fresh", "rotten", "rotten", "semi_fresh"],
    )
    assert metrics["num_samples"] == 4
    assert metrics["accuracy"] == 0.75
    assert metrics["per_class"]["rotten"]["precision"] == 0.5
    assert metrics["per_class"]["rotten"]["recall"] == 1.0
    assert metrics["per_class"]["rotten"]["f1"] == 0.666667
    assert metrics["per_class"]["fresh"]["precision"] == 1.0
    assert metrics["per_class"]["fresh"]["recall"] == 0.5
    assert metrics["per_class"]["semi_fresh"]["f1"] == 1.0
    assert metrics["macro_recall"] == round((0.5 + 1.0 + 1.0) / 3, 6)
    assert metrics["confusion_matrix"] == [[1, 0, 1], [0, 1, 0], [0, 0, 1]]
    assert metrics["labels"] == list(CANONICAL_LABELS)


def test_compute_metrics_rejects_bad_input():
    with pytest.raises(ValueError):
        compute_metrics([], [])
    with pytest.raises(ValueError):
        compute_metrics(["fresh"], ["fresh", "rotten"])
    with pytest.raises(ValueError):
        compute_metrics(["moldy"], ["fresh"])


def test_training_config_roundtrip_and_validation():
    config = TrainingConfig.from_dict({"epochs": 3, "batch_size": 8, "unknown_key": "ignored"})
    assert config.epochs == 3
    assert config.batch_size == 8
    config.validate()

    payload = json.loads(json.dumps(config.to_dict()))
    assert TrainingConfig.from_dict(payload) == config

    with pytest.raises(ValueError):
        TrainingConfig(epochs=0).validate()
    with pytest.raises(ValueError):
        TrainingConfig(image_size=224, resize_size=200).validate()


def test_build_metadata_records_required_fields(tmp_path: Path):
    config = TrainingConfig(epochs=2, seed=42)
    metrics = compute_metrics(["fresh"], ["fresh"])
    metadata = build_metadata(config, metrics, tmp_path / "best.pt", split_sizes={"train": 3, "val": 2})

    data = json.loads(metadata.write(tmp_path / "model-metadata.json").read_text(encoding="utf-8"))
    required = {
        "architecture",
        "model_version",
        "dataset_version",
        "class_mapping",
        "preprocessing",
        "training_seed",
        "hyperparameters",
        "training_date",
        "checkpoint_location",
        "validation_metrics",
    }
    assert required <= set(data)
    assert data["class_mapping"] == {"fresh": 0, "semi_fresh": 1, "rotten": 2}
    assert data["training_seed"] == 42
    assert data["validation_metrics"]["accuracy"] == 1.0
    assert "IMAGENET1K_V1" in data["preprocessing"]["weights"]


def test_training_module_imports_without_torch_installed():
    """The training module must import on a torch-free laptop and fail only when used."""
    import importlib.util

    import food_vision.training as training

    torch_available = importlib.util.find_spec("torch") is not None
    if torch_available:
        pytest.skip("torch is installed; the torch-free import contract cannot be asserted")

    with pytest.raises(ModuleNotFoundError, match="Google Colab"):
        training.require_torch()


def test_notebook_is_valid_json_and_guards_test_split():
    notebook_path = Path(__file__).resolve().parents[1] / "notebooks" / "train_baseline_mobilenetv3.ipynb"
    notebook = json.loads(notebook_path.read_text(encoding="utf-8"))
    assert notebook["nbformat"] == 4
    assert notebook["cells"], "notebook has no cells"

    sources = ["".join(cell["source"]) for cell in notebook["cells"] if cell["cell_type"] == "code"]
    joined = "\n".join(sources)
    assert '"pip", "install", "-q"' in joined
    assert '"torch", "torchvision"' in joined
    assert "EVALUATE_TEST = False" in joined
    assert "APPROVED_TO_TRAIN = False" in joined

    # Only the final gated cell may reference the test split.
    test_referencing = [s for s in sources if "load_test_split" in s]
    assert len(test_referencing) == 1
    assert "EVALUATE_TEST = False" in test_referencing[0]


def test_notebook_cells_are_valid_python():
    import ast
    import re

    notebook_path = Path(__file__).resolve().parents[1] / "notebooks" / "train_baseline_mobilenetv3.ipynb"
    notebook = json.loads(notebook_path.read_text(encoding="utf-8"))
    magic = re.compile(r"^(\s*)[%!]")
    for index, cell in enumerate(notebook["cells"]):
        if cell["cell_type"] != "code":
            continue
        lines = []
        for line in "".join(cell["source"]).splitlines():
            match = magic.match(line)
            # Keep indentation valid: a stripped IPython magic becomes `pass`.
            lines.append(f"{match.group(1)}pass" if match else line)
        ast.parse("\n".join(lines), filename=f"cell[{index}]")
