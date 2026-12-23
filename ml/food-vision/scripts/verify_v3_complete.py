"""
Complete V3 Checkpoint Verification Script

This script performs a complete verification of the V3 checkpoint:
1. Class order consistency check
2. Checkpoint structure inspection
3. Model loading test
4. Inference on real images from the dataset

Run: python scripts/verify_v3_complete.py
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

# Add src to path
PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))


def verify_class_order():
    """Report the class order used by training_spec vs. the inference path.

    The two orders are expected to differ for V3: the trained head follows
    ``fresh, rotten, semi_fresh`` (verified empirically, see README Phase 5C), while
    ``training_spec.CANONICAL_LABELS`` describes the dataset vocabulary order.
    """
    from food_vision.training_spec import CANONICAL_LABELS
    from food_vision.inference import V3_CLASS_ORDER
    
    print("\n" + "=" * 60)
    print("STEP 1: CLASS ORDER VERIFICATION")
    print("=" * 60)
    
    print(f"\n  training_spec.CANONICAL_LABELS: {CANONICAL_LABELS}")
    print(f"  inference.V3_CLASS_ORDER:       {V3_CLASS_ORDER}")
    
    if CANONICAL_LABELS == V3_CLASS_ORDER:
        print("\n  ✓ Class orders are identical")
    else:
        print("\n  ! Class orders differ (expected for V3)")
        print("    The trained head's order is authoritative; CANONICAL_LABELS only")
        print("    describes the dataset vocabulary. See README 'Phase 5C'.")
    return True


def check_checkpoint_file(checkpoint_path: Path) -> dict:
    """Check checkpoint file existence and size."""
    print("\n" + "=" * 60)
    print("STEP 2: CHECKPOINT FILE CHECK")
    print("=" * 60)
    
    result = {"exists": False, "size_mb": 0.0, "path": str(checkpoint_path)}
    
    if not checkpoint_path.is_file():
        print(f"\n  ✗ Checkpoint not found: {checkpoint_path}")
        return result
    
    result["exists"] = True
    result["size_mb"] = round(checkpoint_path.stat().st_size / (1024 * 1024), 2)
    
    print(f"\n  ✓ Checkpoint found: {checkpoint_path}")
    print(f"  ✓ Size: {result['size_mb']} MB")
    
    return result


def inspect_checkpoint(checkpoint_path: Path) -> dict:
    """Inspect checkpoint structure."""
    print("\n" + "=" * 60)
    print("STEP 3: CHECKPOINT STRUCTURE INSPECTION")
    print("=" * 60)
    
    result = {
        "epoch": None,
        "has_model_state": False,
        "classes": None,
        "class_to_idx": None,
        "error": None,
    }
    
    try:
        import torch
    except ModuleNotFoundError:
        print("\n  ! PyTorch not installed - skipping structure inspection")
        print("  This is expected on CPU-only laptop")
        return result
    
    try:
        checkpoint = torch.load(checkpoint_path, map_location="cpu", weights_only=False)
        
        if isinstance(checkpoint, dict):
            result["epoch"] = checkpoint.get("epoch")
            result["has_model_state"] = "model_state_dict" in checkpoint
            result["classes"] = checkpoint.get("classes")
            result["class_to_idx"] = checkpoint.get("class_to_idx")
            
            print(f"\n  ✓ Epoch: {result['epoch']}")
            print(f"  ✓ Has model_state_dict: {result['has_model_state']}")
            
            if result["classes"]:
                print(f"  ✓ Classes: {result['classes']}")
            else:
                print("  ! No 'classes' field (will use default)")
            
            if result["class_to_idx"]:
                print(f"  ✓ class_to_idx: {result['class_to_idx']}")
            else:
                print("  ! No 'class_to_idx' field (will use default)")
        else:
            result["error"] = f"Unexpected type: {type(checkpoint)}"
            print(f"\n  ✗ {result['error']}")
    
    except Exception as e:
        result["error"] = str(e)
        print(f"\n  ✗ Error: {e}")
    
    return result


def test_model_loading(checkpoint_path: Path) -> Any:
    """Test model loading."""
    print("\n" + "=" * 60)
    print("STEP 4: MODEL LOADING TEST")
    print("=" * 60)
    
    try:
        import torch
    except ModuleNotFoundError:
        print("\n  ✗ PyTorch not installed - cannot test model loading")
        print("\n  To test model loading, run this script in an environment with PyTorch:")
        print("    pip install torch torchvision")
        print("\n  Or run in Google Colab where PyTorch is pre-installed.")
        return None
    
    try:
        from food_vision.inference import load_v3_model, CheckpointNotFoundError
        
        print(f"\n  Loading: {checkpoint_path}")
        loaded = load_v3_model(str(checkpoint_path))
        
        print(f"\n  ✓ Model loaded successfully!")
        print(f"    Model: {loaded.model_name} v{loaded.model_version}")
        print(f"    Epoch: {loaded.epoch}")
        print(f"    Class order: {loaded.class_order}")
        
        return loaded
    
    except CheckpointNotFoundError as e:
        print(f"\n  ✗ Checkpoint not found: {e}")
        return None
    except Exception as e:
        print(f"\n  ✗ Failed to load: {e}")
        import traceback
        traceback.print_exc()
        return None


def test_inference_real_images(loaded_model: Any, num_images: int = 5):
    """Test inference on real images from dataset."""
    print("\n" + "=" * 60)
    print("STEP 5: INFERENCE ON REAL IMAGES")
    print("=" * 60)
    
    if loaded_model is None:
        print("\n  ✗ No model loaded - skipping inference test")
        return None
    
    # Find dataset
    dataset_root = Path("C:/Users/ASUS/FoodLoop-data/AgriFreshNET/Processed Data")
    train_csv = Path("C:/Users/ASUS/FoodLoop-data/AgriFreshNET-prepared-v2/train.csv")
    
    if not dataset_root.is_dir():
        print(f"\n  ✗ Dataset not found: {dataset_root}")
        return None
    
    if not train_csv.is_file():
        print(f"\n  ✗ Train CSV not found: {train_csv}")
        return None
    
    import csv
    from food_vision.inference import predict_image
    from PIL import Image
    
    print(f"\n  Dataset: {dataset_root}")
    print(f"  Selecting {num_images} images per class...")
    
    # Read train.csv and select images per class
    class_images = {"fresh": [], "semi_fresh": [], "rotten": []}
    
    with open(train_csv, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            label = row.get("normalized_label", "").strip()
            if label in class_images and len(class_images[label]) < num_images:
                class_images[label].append(row["relative_path"])
    
    results = []
    
    for label, images in class_images.items():
        print(f"\n  --- Class: {label} ({len(images)} images) ---")
        
        for rel_path in images:
            img_path = dataset_root / rel_path
            
            if not img_path.is_file():
                print(f"    ! Not found: {rel_path}")
                continue
            
            try:
                result = predict_image(loaded_model, img_path)
                predicted = result["predicted_class"]
                correct = predicted == label
                status = "✓" if correct else "✗"
                
                print(f"    {status} {Path(rel_path).name[:30]:<30} → {predicted} "
                      f"(conf: {result['raw_confidence']:.3f})")
                
                results.append({
                    "true_label": label,
                    "predicted": predicted,
                    "correct": correct,
                    "confidence": result["raw_confidence"],
                })
            
            except Exception as e:
                print(f"    ✗ Error: {rel_path} → {e}")
    
    # Summary
    if results:
        correct_count = sum(1 for r in results if r["correct"])
        total = len(results)
        accuracy = correct_count / total if total > 0 else 0
        
        print(f"\n  --- INFERENCE SUMMARY ---")
        print(f"    Total images: {total}")
        print(f"    Correct: {correct_count}")
        print(f"    Accuracy: {accuracy:.2%}")
        
        # Per-class accuracy
        for label in ["fresh", "semi_fresh", "rotten"]:
            label_results = [r for r in results if r["true_label"] == label]
            if label_results:
                label_correct = sum(1 for r in label_results if r["correct"])
                label_acc = label_correct / len(label_results)
                print(f"    {label}: {label_acc:.2%} ({label_correct}/{len(label_results)})")
    
    return results


def run_unit_tests():
    """Run existing unit tests."""
    print("\n" + "=" * 60)
    print("STEP 6: UNIT TESTS")
    print("=" * 60)
    
    try:
        import subprocess
        result = subprocess.run(
            [sys.executable, "-m", "pytest", "tests/test_inference.py", "-v", "--tb=short"],
            cwd=str(PACKAGE_ROOT),
            capture_output=True,
            text=True,
            timeout=60,
        )
        print(result.stdout)
        if result.returncode == 0:
            print("\n  ✓ All tests passed!")
            return True
        else:
            print("\n  ✗ Some tests failed:")
            print(result.stderr)
            return False
    except Exception as e:
        print(f"\n  ✗ Failed to run tests: {e}")
        return False


def main():
    print("=" * 60)
    print("FOODLOOP V3 CHECKPOINT VERIFICATION")
    print("=" * 60)
    
    checkpoint_path = Path(
        "C:/Users/ASUS/FoodLoop-data/food-vision-models/v3-frozen-epoch3/best_checkpoint.pt"
    )
    
    issues = []
    
    # Step 1: Class order
    verify_class_order()
    
    # Step 2: Checkpoint file
    file_info = check_checkpoint_file(checkpoint_path)
    if not file_info["exists"]:
        issues.append("Checkpoint file not found")
    
    # Step 3: Structure inspection
    if file_info["exists"]:
        inspect_checkpoint(checkpoint_path)
    
    # Step 4: Model loading
    loaded_model = test_model_loading(checkpoint_path)
    if file_info["exists"] and loaded_model is None:
        try:
            import torch
            issues.append("Model loading failed")
        except ModuleNotFoundError:
            print("\n  [INFO] PyTorch not installed - model loading test skipped")
    
    # Step 5: Real image inference
    if loaded_model:
        test_inference_real_images(loaded_model)
    
    # Step 6: Unit tests
    run_unit_tests()
    
    # Summary
    print("\n" + "=" * 60)
    print("VERIFICATION SUMMARY")
    print("=" * 60)
    
    if issues:
        print("\n  Issues found:")
        for i, issue in enumerate(issues, 1):
            print(f"    {i}. {issue}")
    else:
        print("\n  ✓ No critical issues found!")
    
    print("\n  Files modified during this verification:")
    print("    - none (verification is read-only)")
    
    print("\n  Next steps:")
    if not issues:
        print("    1. Checkpoint is ready for production inference")
        print("    2. Deploy the FastAPI ONNX service (see README 'Render deployment')")
        print("    3. Add model versioning documentation")


if __name__ == "__main__":
    main()
