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

### 2. Run full dataset audit
```powershell
python scripts/audit_dataset.py --input path\to\dataset_dir --output-dir .
```

### 3. Generate manifests only
```powershell
python scripts/generate_manifest.py --input path\to\dataset_dir --output-dir .
```

### 4. Run unit tests
```powershell
python -m pytest tests/ -v
```
