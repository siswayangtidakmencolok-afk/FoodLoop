# FoodLoop Food Vision (`ml/food-vision`)

Modular, CPU-only dataset audit and ML workspace for FoodLoop Phase 5 (Food Vision Intelligence).

## Dataset Provenance & License
- **Target Dataset:** AgriFreshNET — Mendeley Data Version 1
- **DOI:** `10.17632/42m5tb7yv9.1`
- **License:** CC BY 4.0
- **Note:** Raw datasets and large model weights are **never** committed to Git.

## Setup (Windows PowerShell)
```powershell
cd ml\food-vision
python -m pip install -r requirements.txt
```

## Setup (Google Colab)
```bash
%cd /content/FoodLoop/ml/food-vision
pip install -r requirements.txt
```

## Usage

### 1. Inspect a ZIP archive or directory (without full extraction)
```powershell
python scripts/inspect_archive.py --input path\to\AgriFreshNET.zip
```

### 2. Run full dataset audit (external read-only dataset)
Near-duplicate pairwise pHash comparison is disabled by default (`enable_near_duplicate_check: false` in `configs/audit.yaml`) so initial audits on ~14,000+ images run safely on a laptop. SHA-256 and normalized decoded-pixel duplicate checks remain active. All outputs are written to `ml/food-vision/manifests/` and `ml/food-vision/reports/` without modifying the source dataset.

```powershell
cd c:\Users\ASUS\FoodLoop\ml\food-vision
python scripts/audit_dataset.py --input "C:\Users\ASUS\FoodLoop-data\AgriFreshNET\Processed Data" --output-dir .
```

### 3. Generate manifests only
```powershell
python scripts/generate_manifest.py --input path\to\dataset_dir --output-dir .
```

### 4. Run unit tests
```powershell
python -m pytest tests/ -v
```

## Phase 5B — Baseline training (Google Colab only)

The baseline is a MobileNetV3-Small transfer-learning classifier for `fresh` / `semi_fresh` /
`rotten`. **Training never runs on the local laptop** (limited RAM, no GPU, no local PyTorch).

### Files
| File | Role |
| --- | --- |
| `src/food_vision/training_spec.py` | Torch-free split loading, class mapping, leakage checks, metrics, model metadata |
| `src/food_vision/training.py` | Lazy dataset, transforms, MobileNetV3-Small model, train/eval loop, checkpoints |
| `configs/training.yaml` | `smoke` and `baseline` presets |
| `notebooks/train_baseline_mobilenetv3.ipynb` | Colab entry point (installs its own dependencies) |

`training.py` imports PyTorch inside its functions, so the module — and every test in
`tests/test_training_spec.py` — imports cleanly on a machine without PyTorch. Missing local
PyTorch is expected, not a failure.

### Test-set rule
`test.csv` is reserved for the single final evaluation after the configuration is frozen.
`load_split()` rejects any split name other than `train`/`val`; `load_test_split()` exists only
for the gated final cell in the notebook.

### Expected dataset layout
```
<DATA_ROOT>/AgriFreshNET-prepared-v2/{train.csv,val.csv,test.csv}
<DATA_ROOT>/AgriFreshNET/Processed Data/<relative_path from CSV>
```
The prepared directory contains CSV manifests only; images stay in the source dataset.

### Colab steps
1. Upload the repo and `FoodLoop-data` to Drive (or clone the repo into `/content/FoodLoop`).
2. `Runtime > Change runtime type > T4 GPU` (CPU works but is much slower).
3. Open `notebooks/train_baseline_mobilenetv3.ipynb`.
4. Edit `REPO_ROOT` / `DATA_ROOT` in cell 2 to match your Drive layout.
5. Cell 1 installs and verifies `torch` + `torchvision` **inside the Colab runtime**.
6. Cell 3 validates splits, class mapping, and image paths (no torch needed).
7. Cell 4 runs the **smoke preset**: 48 images/class, 1 epoch, 6 batches per split. It must
   produce `checkpoints/best.pt`, `checkpoints/last.pt`, `config.json`, `history.json`, and
   `model-metadata.json` before continuing.
8. Cell 5 runs the full baseline — only after setting `APPROVED_TO_TRAIN = True`.
9. Cell 6 is the final test evaluation — only after setting `EVALUATE_TEST = True` on a frozen
   configuration.

### Execution from a shell in Colab (no notebook)
```bash
%cd /content/FoodLoop/ml/food-vision
python -c "import torch, torchvision; print(torch.__version__, torch.cuda.is_available())"
python - <<'PY'
import sys; sys.path.insert(0, "src")
from pathlib import Path
from food_vision.training import run_training
from food_vision.training_spec import TrainingConfig

run_training(
    TrainingConfig(epochs=1, batch_size=16, max_samples_per_class=48),
    prepared_dir=Path("/content/FoodLoop-data/AgriFreshNET-prepared-v2"),
    image_root=Path("/content/FoodLoop-data/AgriFreshNET/Processed Data"),
    run_dir=Path("runs/smoke"),
    max_train_batches=6,
    max_val_batches=6,
)
PY
```

### Outputs per run
```
runs/<run_name>/
  config.json            # hyperparameters actually used
  history.json           # per-epoch train/val loss, accuracy, macro-F1
  model-metadata.json    # architecture, versions, class mapping, preprocessing, seed, metrics
  checkpoints/best.pt    # best validation accuracy
  checkpoints/last.pt    # last epoch (use with resume_from=...)
```

### Local commands that are safe (no training, no GPU, no extra installs)
```powershell
cd ml\food-vision
python -m pytest tests\ -q
python -c "import sys; sys.path.insert(0,'src'); import food_vision.training, food_vision.training_spec; print('imports ok')"
```

### Status
IMPLEMENTED + TESTED as code. The model itself is **not trained** — no checkpoint or
`model-metadata.json` from a real run exists yet, and none will be produced until the Colab
notebook is executed with approval.

### Model versioning record
Every actual `run_training` call writes `model-metadata.json` with: architecture, model version,
dataset version, class mapping, preprocessing (train + eval), training seed, hyperparameters,
training date (UTC), checkpoint location, validation metrics, split sizes, device, and
`torch.__version__`. A missing file means no training run happened.
