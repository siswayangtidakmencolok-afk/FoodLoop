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
`classes = ['fresh', 'rotten', 'semi_fresh']`, while `training_spec.CANONICAL_LABELS` is
`('fresh', 'semi_fresh', 'rotten')`. If the checkpoint order is authoritative, every
`semi_fresh` and `rotten` prediction is swapped. This procedure decides the question with
evidence instead of assumption.

**Measured result (2026-12-23).** Both candidate mappings were scored from the *same* ONNX
logits, over the exact **validation split of the frozen run** `frozen-epoch3-20261219`
(1,942 images). This is the split the checkpoint itself was selected on, so the scores below
are directly comparable to its recorded `best_validation_macro_f1`.

| Candidate order | Accuracy | Macro-F1 |
| --- | --- | --- |
| `('fresh', 'rotten', 'semi_fresh')` — checkpoint `classes` | **0.907312** | **0.905318** |
| `('fresh', 'semi_fresh', 'rotten')` — `CANONICAL_LABELS` | 0.325438 | 0.325914 |

Resolution: **1.942 validation images**, class order **`fresh, rotten, semi_fresh`**
(index 0 = fresh, 1 = rotten, 2 = semi_fresh).

### Provenance of these numbers

| Value | Source |
| --- | --- |
| Validation images: 1,942 | `validation_inference_cpu.json` → `validation_samples`; row count of `validation_predictions_cpu.csv` |
| Accuracy 0.907312 | `validation_inference_cpu.json` → `accuracy` (`0.9073120494335737`) |
| Macro-F1 0.905318 | `validation_inference_cpu.json` → `macro_f1` (`0.9053177538974703`) |
| Class order `fresh, rotten, semi_fresh` | `validation_inference_cpu.json` → `class_order`; `classes` in `best_checkpoint.pt` and `freeze_manifest.json` |
| ONNX 0.905318 / 0.907312 | ONNX Runtime re-scoring of the same 1,942 images (this audit) |

The ONNX re-scoring reproduces the frozen run: it agrees with
`validation_predictions_cpu.csv` on **1.942 of 1.942 predictions (agreement 1.0000)**, and its
confusion matrix is digit-for-digit identical to the recorded one
(`[[581, 6, 61], [2, 658, 11], [60, 40, 523]]`, rows = actual label, columns = class index).
The run's own `best_validation_macro_f1` is `0.9063059457380639`, a difference of
`-0.000988` (about 0.1 percentage point) from the ONNX re-score. The cause of that residual gap
was not investigated; both figures come from the same 1,942 images.

Artifact hashes used for this check: ONNX
`48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729`,
checkpoint `12a4973d440816d58153f71abf492cb6bdba1feed2f90026b8eabb299434226c`,
`validation_predictions_cpu.csv` `7090b4aad1d338cfc63a4b326b7b3d3390e3a760e913fbbcb3c2305747352b2b`.

Verdict: **CANONICAL ORDER REFUTED**. The checkpoint `classes` field is authoritative, not
stale metadata. `inference.V3_CLASS_ORDER` and `onnx_inference.V3_CLASS_ORDER` therefore both
use `('fresh', 'rotten', 'semi_fresh')`, and `resolve_v3_class_order()` prefers the
checkpoint's own `classes`/`class_to_idx` over the module default.

### Provenance limitation (open)

The ONNX export script is **not available** — neither in this repository nor alongside the
training artifacts. The graph records `producer: pytorch`, `graph: main_graph`, an empty
`custom_metadata_map`, and no class labels, so the export step itself cannot be audited. What
is established here is the index order of *this specific graph*, verified against the frozen
run's own predictions and hashed above. It is **not** a guarantee that a future re-export will
preserve the order. Before deploying any re-exported model, re-run the empirical check and
update the pinned SHA-256 in `service/fetch_model.py`.

### Superseded diagnostic on `prepared-v2`

An earlier pass scored the same two candidates on `prepared-v2/val.csv` (2,113 rows) because
`AgriFreshNET-prepared-v3` was not available locally. That split does not match the
checkpoint's recorded `validation_images: 1942`, so its figures (0.9554 vs 0.3291 macro-F1)
are **not** comparable to `best_validation_macro_f1` and are superseded by the run-matched
numbers above. The direction of the conclusion was unchanged, because both candidates always
consume identical logits.

### Out of scope: independent test

The figures above are **validation** metrics only. The independent test split is separate and
must not be mixed with them: its frozen report (`independent_test_v3_report.json`) records
2,310 samples with macro-F1 `0.9164685904832655` for dataset `AgriFreshNET-prepared-v3`,
class order `fresh, rotten, semi_fresh`, evaluated after freezing — it played no part in
selecting the checkpoint order.

### Dataset identity gate (mandatory)

The checkpoint's own `config` records `dataset: 'AgriFreshNET prepared-v3'` with
`train_images: 9817` and `validation_images: 1942`. `AgriFreshNET-prepared-v3` does not exist as a
directory on the local laptop, and `prepared-v1`/`prepared-v2` do not match those counts (2,113
validation rows each). The 1,942-image validation rows that exactly match the run are recoverable
from the frozen run's own `validation_predictions_cpu.csv`, whose `relative_path` column resolves
against `AgriFreshNET/Processed Data`.

Scoring a mismatched split produces numbers that cannot be compared to the checkpoint's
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
| `CANONICAL ORDER REFUTED` | Checkpoint order scores higher | Use the checkpoint order in `V3_CLASS_ORDER` (this is the V3 outcome) |
| `INCONCLUSIVE` | Both mappings score identically | Do not change anything; investigate the data instead |

Sanity check: the winning mapping should land within a few points of `0.9063059457380639`,
which is the `best_validation_macro_f1` stored in the checkpoint. A large negative delta means
the preprocessing or split differs from the original training run, not necessarily that the
mapping is wrong. The V3 measurement above lands at `0.905318`, within `0.001` of it, which is
consistent with the same preprocessing and split as the original run.

### Reproducibility

The report embeds checkpoint SHA-256, split CSV SHA-256, image root, image count, eval transform,
`torch`/`torchvision`/Python versions, device, and git commit. Re-running on the same inputs
reproduces the same numbers; the run is CPU-deterministic (single-threaded-friendly, no RNG use).

The 1,942-image result above was produced without torch: `onnxruntime` ran the exported graph
over the `relative_path` values listed in `validation_predictions_cpu.csv`, applying the same
`Resize(256) -> CenterCrop(224) -> ImageNet normalize` transform, and both candidate orders were
scored from those logits. The run is reproducible from three hashed inputs only:
`foodloop_model_v3.onnx`, `validation_predictions_cpu.csv`, and
`AgriFreshNET/Processed Data`.

### Files

| File | Role |
| --- | --- |
| `src/food_vision/class_order_verification.py` | Torch-free comparison core (also unit-tested) |
| `scripts/verify_v3_class_order.py` | CLI: one forward pass, both mappings, markdown + JSON report |
| `notebooks/verify_v3_class_order_colab.ipynb` | Colab entry point: Drive mount, identity pre-check, hash-pinned code, report to Drive |
| `tests/test_class_order_verification.py` | 30 torch-free tests for the comparison core and identity gate |
| `reports/v3-class-order-verification.md` | Generated report (not committed; produced by a torch run) |

## ONNX Runtime CPU Service (No PyTorch)

The FastAPI service in `service/app.py` runs the exported ONNX graph through
`onnxruntime` `CPUExecutionProvider`. It never imports `torch`.

### Local run

```powershell
cd c:\Users\ASUS\FoodLoop\ml\food-vision
pip install -r service\requirements.txt
$env:FOOD_VISION_ONNX_PATH = "C:\Users\ASUS\FoodLoop-data\food-vision-models\foodloop_model_v3.onnx"
python service\app.py            # honours $env:PORT, defaults to 8000
```

`FOOD_VISION_ONNX_PATH` is optional: when it is unset the service loads
`artifacts/foodloop_model_v3.onnx`, the exact path `service/fetch_model.py` writes to. An
unusable `PORT` value (empty, non-numeric, out of range) falls back to 8000 instead of
crashing the Start command.

`service/requirements.txt` is deliberately separate from `requirements.txt`: the latter stays
a minimal dataset-audit set for the laptop, while the service needs FastAPI, Uvicorn,
onnxruntime, python-multipart, Pillow, and NumPy.

Endpoints:
- `GET /health` — readiness plus ONNX provider info (`503` when the model is unavailable).
  Includes `auth_required` so a deployment can be checked without sending a key.
- `POST /predict` — `multipart/form-data` with an `image` field. Returns `predicted_class`,
  `class_scores`, `inference_time_ms`, `is_calibrated: false`, and safety limitations.

### Request guards

| Guard | Value | Response |
| --- | --- | --- |
| Upload size | 4 MB (`MAX_UPLOAD_BYTES`) | `413 image_too_large` |
| Pixel budget | 40 MP (`MAX_IMAGE_PIXELS`) | `413 image_too_large` |
| Format | JPEG / PNG / WebP | `400 invalid_image` |
| Bearer key | `FOOD_VISION_API_KEY` when set | `401 unauthorized` |

The pixel budget matters more than the byte limit: a 4 MB JPEG can decode to 100 MP, and
decoding allocates ~3 bytes per pixel. Measured peak RSS on a real Uvicorn process was 82 MB
idle, 362 MB for a 6000×6000 image, and 712 MB for 9000×9000 — the last one exceeds the
512 MB Render Free limit, which is why the 40 MP cap exists.

### Render Free deployment

Render Free gives 0.1 CPU, 512 MB RAM, an ephemeral filesystem, no shell access, and
spin-down after 15 minutes idle (~1 minute cold start).

1. **Root directory:** `ml/food-vision` (the service resolves `src/` relative to
   `service/app.py`, so the repo root will not work).
2. **Build command:**
   ```
   pip install -r service/requirements.txt && python service/fetch_model.py
   ```
3. **Start command:**
   ```
   python service/app.py
   ```
   Render injects `PORT` and `__main__` binds it via `resolve_port()`. A missing, empty,
   non-numeric, or out-of-range value falls back to 8000 rather than failing the boot.
4. **Environment variables:**
   | Variable | Required | Purpose |
   | --- | --- | --- |
   | `FOOD_VISION_ONNX_PATH` | optional | Path to the ONNX file; defaults to `artifacts/foodloop_model_v3.onnx`, so it can be omitted when the build step downloads there |
   | `FOOD_VISION_MODEL_URL` | yes (build) | HTTPS URL the build step downloads the model from |
   | `FOOD_VISION_MODEL_SHA256` | optional | Overrides the audited default hash |
   | `FOOD_VISION_API_KEY` | recommended | Enables Bearer auth on `/predict` |
5. **Vercel side:** set `FOOD_VISION_CLOUD_URL` to the Render URL and `FOOD_VISION_API_KEY`
   to the same key. Both are server-only; neither is `NEXT_PUBLIC_`.

### Model distribution (the ONNX file is not in Git)

`.gitignore` excludes `*.onnx` and `ml/food-vision/artifacts/`, so the 6.09 MB graph must be
supplied at build time. `service/fetch_model.py` downloads it from `FOOD_VISION_MODEL_URL`,
verifies SHA-256 `48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729`, and
writes it to `FOOD_VISION_ONNX_PATH`. A hash mismatch deletes the partial file and fails the
build, so a corrupted or substituted model can never serve traffic.

Host the file anywhere reachable over HTTPS (a release asset, an object store, or a private
bucket with a signed URL). Do not commit it and do not paste it into an environment variable.

### Vercel Python Runtime deployment (standalone project)

Render Free cannot be provisioned while card verification is pending, so the same service can
be deployed as a **separate** Vercel project that runs the FastAPI app on the Python runtime.
The Next.js project in the repository root is untouched: it only consumes the URL through
`FOOD_VISION_CLOUD_URL`.

Deploy it as a new Vercel project with:

| Setting | Value |
| --- | --- |
| Root Directory | `ml/food-vision` |
| Framework Preset | `fastapi` (also pinned in `vercel.json`, so detection is not inferred) |
| Build Command | *(leave empty — `vercel.json` / `pyproject.toml` supply it)* |
| Install Command | *(leave empty — `pyproject.toml` drives it)* |
| Start Command | *(not used by Vercel; `app` is imported directly)* |
| Output Directory | *(not used)* |

The files that make this a Vercel function and do not affect a Render or local run:

| File | Role |
| --- | --- |
| `main.py` | Vercel entrypoint. Exposes `app`, resolves and verifies the model at lifespan startup, and implements the `--fetch-model` build mode |
| `pyproject.toml` | Runtime dependencies and `requires-python = "~=3.12.0"`, `[tool.vercel] entrypoint = "main:app"`, and the `build` script |
| `vercel.json` | `framework: "fastapi"`, `maxDuration: 60` for `main.py`, and `excludeFiles` for `tests/`, `notebooks/`, `scripts/`, `configs/` |
| `.vercelignore` | Keeps `tests/`, `notebooks/`, `scripts/`, `configs/`, caches, and virtualenvs out of the bundle; **does not** exclude `artifacts/` |
| `service/fetch_model.py` | Shared download + SHA-256 verification used by both the build step and the runtime fallback |

`pyproject.toml` exists so the deployment does **not** pick up `requirements.txt`.
Vercel resolves Python manifests as `pyproject.toml` → `Pipfile.lock` → `Pipfile` →
`requirements.txt` → …, and that root `requirements.txt` is the laptop dataset-audit set
(Pillow, PyYAML, NumPy, pytest). Declaring the runtime deps in `pyproject.toml` keeps torch,
pytest, and PyYAML out of the inference function without touching the audit file.

Environment variables (names only — never commit or paste values):

| Variable | Required | Purpose |
| --- | --- | --- |
| `FOOD_VISION_API_KEY` | recommended | Enables Bearer auth on `/predict`; must match the Next.js copy |
| `FOOD_VISION_MODEL_URL` | optional | Overrides the default GitHub Release asset URL |
| `FOOD_VISION_MODEL_SHA256` | optional | Overrides the audited SHA-256 |
| `FOOD_VISION_ONNX_PATH` | optional | Model path; defaults to the build output under `artifacts/` |

`PORT` and a Start Command are **not** used here. Vercel imports `app` from `main.py`;
`resolve_port()` and `uvicorn.run()` in `service/app.py` stay inside `__main__` and are
harmless on Vercel.

#### How the model reaches the function

1. The build step runs `python main.py --fetch-model` (declared in `[tool.vercel.scripts]`),
   which downloads the release asset to `artifacts/foodloop_model_v3.onnx` and verifies its
   SHA-256. It runs after dependency installation and before the source tree is packed, so the
   verified file is included in the deployment bundle. A mismatch or a network failure exits
   non-zero and fails the build instead of shipping a broken function.

   The build step is deliberately import-light. Vercel runs the Build Command in a separate
   step from the function import, and `main.py` keeps `fastapi`, `onnxruntime`, and
   `service.app` inside function-scoped imports (`_create_runtime_app()`,
   `_load_onnx_model()`). Only the standard library and `service.fetch_model` are needed to
   download the file, and the `--fetch-model` dispatch sits above `app = _create_runtime_app()`.
   Without that split, a broken runtime import would surface as a model-provisioning failure
   and hide its real cause; a regression test asserts that running `--fetch-model` in a
   subprocess leaves `fastapi`, `onnxruntime`, and `service.app` out of `sys.modules`.
2. At runtime the function filesystem is **read-only except `/tmp`** (500 MB per instance).
   `resolve_onnx_path()` therefore prefers `FOOD_VISION_ONNX_PATH`, then a bundled
   `artifacts/foodloop_model_v3.onnx`, then `Path(tempfile.gettempdir())`.
3. `ensure_onnx_file()` re-verifies the SHA-256 on every cold start. If the bundled copy is
   missing or corrupt it re-downloads into `/tmp`; if `/tmp` itself is unwritable it raises
   and the service reports `503 unavailable` through `/health` rather than serving predictions
   from an unverified graph.

No `vercel --prod` and no `requirements.txt` change are needed, and the ONNX binary stays out
of Git.

#### Vercel-specific limits

- **Request body limit is 4.5 MB.** The service still enforces its own 4 MB
  (`MAX_UPLOAD_BYTES`) cap, but a near-4 MB JPEG plus multipart framing can approach the
  platform ceiling and be rejected with a Vercel 413 before FastAPI sees it. The Food Check UI
  compresses uploads well below this; if a platform-level 413 ever appears, reduce the client
  cap rather than raising the service cap.
- **Python version.** Vercel supports 3.12 (default), 3.13, 3.14, and 3.15, so
  `requires-python` pins 3.12. A local interpreter older than 3.12 (for example 3.10) can still
  run the tests, but that is outside the deployed range and is a fidelity gap, not a
  guarantee.
- **`maxDuration` 60 s.** The function is capped at 60 s in `vercel.json`; `/predict` on CPU is
  tens of milliseconds after the model is loaded, so this is only headroom for a cold start.
- **No persistent disk.** `/tmp` is per-instance and temporary, so every new instance
  re-verifies and, when the bundle copy is absent, re-downloads the 6.09 MB graph.
- **No Python tree-shaking.** Vercel ships every file that is not excluded, so
  `.vercelignore` is what keeps the offline dataset tooling out of the function. It works
  alongside the `excludeFiles` glob in `vercel.json`, which only controls which files are
  treated as function sources.

#### First-request cold start

The first invocation on a fresh instance pays module import + SHA-256 verification of 6.09 MB
+ ONNX session creation, which exceeds the 2.5 s `COLD_START_PROBE_BUDGET_MS` used by
`src/lib/food-vision-client.ts`. The client already handles this: it reports `warming_up`,
the browser waits `Retry-After` (20 s), and the second attempt hits a warm instance. No timeout
increase is needed — the existing protocol covers Vercel exactly as it covers a spun-down
Render instance.

### Cold start and the Vercel function limit

A spun-down Render Free instance takes ~1 minute to boot, which no Vercel function may hold
open. The feature therefore does **not** raise the inference timeout; it keeps the total
server time bounded and moves the wait into the browser:

1. `src/lib/food-vision-client.ts` probes `GET /health` with a 2.5 s budget
   (`COLD_START_PROBE_BUDGET_MS`). A refusal, a timeout, or a platform 5xx means the instance
   is still booting, so the client returns `warming_up` with `retryAfterSeconds = 20`
   (`COLD_START_RETRY_AFTER`) **without** opening the inference request.
2. A `200` whose `model_loaded` is `true` means the graph is ready, and inference proceeds
   with the existing 10 s budget.
3. A `503` carrying our own `{"status": "unavailable"}` body means the process is up but the
   model failed to load. That is returned as `model_unavailable`, never retried.
4. `src/app/api/food-vision/predict/route.ts` maps `warming_up` to HTTP 503 plus a
   `Retry-After` header and declares `export const maxDuration = 30`.
5. `src/components/food-image/food-image-check.tsx` waits `Retry-After` seconds (capped at
   20) in the browser and retries once, so the cold start never consumes function time.

`MAX_REQUEST_BUDGET_MS` (probe + inference, 12.5 s) stays well below `maxDuration`; a
regression test asserts that bound so the timeout cannot silently drift upward.

### Known limits before Production

- The `warming_up` path is only exercised against mocks so far. Verifying it end to end
  requires a deployed Render service that has actually spun down.
- `DEFAULT_DATASET_VERSION` in `onnx_inference.py` still reports
  `AgriFreshNET-prepared-v2` while the checkpoint was trained on `prepared-v3`. This is a
  cosmetic label in the API response, not a mapping error.
- Render Free has no persistent disk, so the model is re-downloaded on every deploy and on
  every cold start that follows a restart.
- `main.py` re-verifies the SHA-256 of the 6.09 MB graph on every cold start. That is a
  deliberate trade (a substituted model can never serve traffic) but it costs roughly 30-60 ms
  of hashing per new instance.
- The Vercel build step downloads the release asset, so the build depends on GitHub
  reachability. Setting `FOOD_VISION_MODEL_URL` to a mirror removes that dependency.
