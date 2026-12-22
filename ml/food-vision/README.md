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

## Phase 5C - Empirical V3 class-order verification

**Why this exists.** The frozen `best_checkpoint.pt` records
`classes = ['fresh', 'rotten', 'semi_fresh']`, while `training_spec.CANONICAL_LABELS` and
`inference.V3_CLASS_ORDER` are `('fresh', 'semi_fresh', 'rotten')`. If the checkpoint order is
authoritative, every `semi_fresh` and `rotten` prediction is currently swapped. The repository
contains no code path that wrote that `classes` field, so its provenance is unproven. This
procedure decides the question with evidence instead of assumption.

### Dataset identity gate (mandatory)

The checkpoint's own `config` records `dataset: 'AgriFreshNET prepared-v3'` with
`train_images: 9817` and `validation_images: 1942`. Neither `AgriFreshNET-prepared-v3` nor any
training run output exists on the local laptop, and `prepared-v1`/`prepared-v2` do not match
those counts. Scoring v2 would produce numbers that cannot be compared to the checkpoint's
`best_validation_macro_f1`, so `check_dataset_identity()` compares the loaded split sizes against
the checkpoint record and the CLI **refuses to score (exit code 3)** on a mismatch.

Pass `--allow-dataset-mismatch` only for a diagnostic run, never to establish the class order.

### Procedure

| Step | Command / action | Needs torch |
| --- | --- | --- |
| 1. Validate inputs | `python scripts/verify_v3_class_order.py --dry-run` | no |
| 2. Score both mappings | `python scripts/verify_v3_class_order.py` | yes |
| 3. Read the report | `reports/v3-class-order-verification.md` + `.json` | no |

Run step 2 in the Colab runtime (or any machine with `torch` + `torchvision`), pointing at the
**prepared-v3** directory the checkpoint was trained on:

```bash
%cd /content/FoodLoop/ml/food-vision
python scripts/verify_v3_class_order.py \
  --checkpoint "/content/.../v3-frozen-epoch3/best_checkpoint.pt" \
  --prepared-dir "/content/.../AgriFreshNET-prepared-v3" \
  --image-root "/content/.../AgriFreshNET/Processed Data"
```

Default paths are the local Windows `prepared-v2` ones, so the argument-free command here
deliberately fails the identity gate.

### Running it in Google Colab

`notebooks/verify_v3_class_order_colab.ipynb` is the prepared entry point. It mounts Drive,
pre-checks the split row counts against the checkpoint record (9817 / 1942) **before** any
inference, verifies the SHA-256 of the six verifier files it runs, then calls the CLI and writes
the report to Drive.

The verifier is not on `origin/main` yet, so the notebook does not clone the repository. Build the
upload bundle from the local checkout and upload it to `/content/`:

```powershell
cd ml\food-vision
python -c "import zipfile,pathlib; f=['src/food_vision/__init__.py','src/food_vision/training_spec.py','src/food_vision/training.py','src/food_vision/inference.py','src/food_vision/class_order_verification.py','scripts/verify_v3_class_order.py']; z=zipfile.ZipFile(pathlib.Path.home()/'Downloads'/'foodloop-verifier.zip','w',zipfile.ZIP_DEFLATED); [z.write(x,x) for x in f]; z.close()"
```

Then in Colab: upload `foodloop-verifier.zip`, open the notebook, edit the three paths in cell 2
(`CHECKPOINT`, `PREPARED_DIR`, `IMAGE_ROOT`), and run all cells. The notebook stops instead of
scoring when the Drive directory is not prepared-v3, when a file hash differs, or when the
identity gate exits with code 3.

Expected runtime: ~2-4 min on a T4 GPU / ~8-12 min on CPU for a ~2,000-image validation split
(one forward pass only, no training).

### What it does

1. Loads the checkpoint **read-only** (never writes to the checkpoint directory) and records
   its SHA-256.
2. Reads the checkpoint's own `config` with a metadata-only unpickler (no torch, no tensor
   reconstruction) and refuses to score when the loaded split sizes disagree with
   `train_images` / `validation_images`.
3. Loads `val.csv` (or `test.csv` with `--split test`) and asserts every image resolves.
4. Runs **one** deterministic forward pass: `model.eval()`, `torch.no_grad()`, eval transform
   `Resize(256) -> CenterCrop(224) -> ToTensor -> Normalize(ImageNet)`, no augmentation, no
   shuffling, batch order fixed by the CSV.
5. Collects the top-1 index per image and scores it under **both** candidate mappings. Because
   both candidates consume the *same* indices, the score difference can only come from the
   mapping, never from inference noise.
6. Reports macro-F1, accuracy, per-class precision/recall/F1/support, both confusion matrices,
   the per-index prediction distribution, the number of images where the two mappings disagree,
   and the delta against the checkpoint's own `best_validation_macro_f1` (0.9063).

Class order is never assumed: `candidate_orders()` reads `classes` from the checkpoint and only
falls back to the observed constant when the field is absent.

### Reading the verdict

| Verdict | Meaning | Action |
| --- | --- | --- |
| `CANONICAL ORDER CONFIRMED` | Canonical scores higher; the checkpoint `classes` field is stale metadata | Leave `V3_CLASS_ORDER` unchanged; document the stale field |
| `CANONICAL ORDER REFUTED` | Checkpoint order scores higher | Correct `V3_CLASS_ORDER` before any integration work |
| `INCONCLUSIVE` | Both mappings score identically | Do not change anything; investigate the data instead |

Sanity check: the winning mapping should land within a few points of `0.9063059457380639`,
which is the `best_validation_macro_f1` stored in the checkpoint. A large negative delta means
the preprocessing or split differs from the original training run, not necessarily that the
mapping is wrong.

### Reproducibility

The report embeds checkpoint SHA-256, split CSV SHA-256, image root, image count, eval transform,
`torch`/`torchvision`/Python versions, device, and git commit. Re-running on the same inputs
reproduces the same numbers; the run is CPU-deterministic (single-threaded-friendly, no RNG use).

### Files

| File | Role |
| --- | --- |
| `src/food_vision/class_order_verification.py` | Torch-free comparison core (also unit-tested) |
| `scripts/verify_v3_class_order.py` | CLI: one forward pass, both mappings, markdown + JSON report |
| `notebooks/verify_v3_class_order_colab.ipynb` | Colab entry point: Drive mount, identity pre-check, hash-pinned code, report to Drive |
| `tests/test_class_order_verification.py` | 30 torch-free tests for the comparison core and identity gate |
| `reports/v3-class-order-verification.md` | Generated report (not committed; produced by a torch run) |

## Local ONNX Runtime CPU Service (No PyTorch)

Run the FastAPI inference service using the dedicated `food-vision-runtime` virtual environment:

```powershell
cd c:\Users\ASUS\FoodLoop\ml\food-vision
$env:FOOD_VISION_ONNX_PATH = "C:\Users\ASUS\FoodLoop-data\food-vision-models\foodloop_model_v3.onnx"
C:\Users\ASUS\FoodLoop-data\food-vision-runtime\.venv\Scripts\python.exe -m uvicorn service.app:app --host 127.0.0.1 --port 8000
```

Endpoints:
- `GET http://127.0.0.1:8000/health` — returns service readiness and ONNX provider info (`503` if model is unavailable).
- `POST http://127.0.0.1:8000/predict` — accepts `multipart/form-data` (`image` field, max 4 MB) and returns `predicted_class`, `class_scores`, `inference_time_ms`, `is_calibrated: false`, and safety limitations.

