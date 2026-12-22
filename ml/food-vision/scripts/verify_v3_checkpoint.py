"""
V3 Checkpoint Verification Script

This script verifies that the V3 checkpoint can be loaded and used for inference.
It checks:
1. Checkpoint file existence and size
2. Checkpoint structure (epoch, model_state_dict keys)
3. Class order consistency
4. Model loading capability
5. Inference on test images (if available)

Run with: python scripts/verify_v3_checkpoint.py
"""

from __future__ import annotations

import sys
from pathlib import Path
from dataclasses import dataclass
from typing import Any

# Add src to path
PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))


@dataclass
class CheckpointInfo:
    """Information extracted from checkpoint."""
    path: Path
    exists: bool
    size_mb: float = 0.0
    epoch: int | None = None
    has_model_state: bool = False
    has_optimizer_state: bool = False
    has_config: bool = False
    has_history: bool = False
    classes: list[str] | None = None
    class_to_idx: dict[str, int] | None = None
    error: str | None = None


def check_checkpoint_file(path: Path) -> CheckpointInfo:
    """Check checkpoint file existence and basic properties."""
    info = CheckpointInfo(path=path, exists=path.is_file())
    
    if not info.exists:
        info.error = f"Checkpoint not found: {path}"
        return info
    
    info.size_mb = round(path.stat().st_size / (1024 * 1024), 2)
    return info


def inspect_checkpoint_structure(path: Path) -> CheckpointInfo:
    """Inspect checkpoint structure without loading model weights."""
    info = check_checkpoint_file(path)
    
    if not info.exists:
        return info
    
    try:
        import torch
    except ModuleNotFoundError:
        info.error = "PyTorch not installed. Cannot inspect checkpoint structure."
        return info
    
    try:
        # Load checkpoint to CPU
        checkpoint = torch.load(path, map_location="cpu", weights_only=False)
        
        # Check top-level keys
        if isinstance(checkpoint, dict):
            info.epoch = checkpoint.get("epoch")
            info.has_model_state = "model_state_dict" in checkpoint
            info.has_optimizer_state = "optimizer_state_dict" in checkpoint
            info.has_config = "config" in checkpoint
            info.has_history = "history" in checkpoint
            
            # Check for class mapping
            info.classes = checkpoint.get("classes")
            info.class_to_idx = checkpoint.get("class_to_idx")
            
            # Also check config for class mapping
            if info.has_config and isinstance(checkpoint.get("config"), dict):
                config = checkpoint["config"]
                if "classes" in config:
                    info.classes = config["classes"]
                if "class_to_idx" in config:
                    info.class_to_idx = config["class_to_idx"]
        else:
            info.error = f"Unexpected checkpoint type: {type(checkpoint)}"
    
    except Exception as e:
        info.error = f"Failed to load checkpoint: {e}"
    
    return info


def verify_class_order_consistency():
    """Verify class order between training_spec and inference modules."""
    from food_vision.training_spec import CANONICAL_LABELS
    from food_vision.inference import V3_CLASS_ORDER
    
    print("\n" + "=" * 60)
    print("CLASS ORDER VERIFICATION")
    print("=" * 60)
    
    print(f"\ntraining_spec.CANONICAL_LABELS: {CANONICAL_LABELS}")
    print(f"inference.V3_CLASS_ORDER:       {V3_CLASS_ORDER}")
    
    if CANONICAL_LABELS == V3_CLASS_ORDER:
        print("\n✓ Class orders are CONSISTENT")
        return True
    else:
        print("\n✗ Class orders are INCONSISTENT!")
        print("\nThis is a CRITICAL BUG:")
        print(f"  Training uses: fresh=0, semi_fresh=1, rotten=2")
        print(f"  Inference uses: fresh=0, rotten=1, semi_fresh=2")
        print("\nPredictions will be WRONG for semi_fresh and rotten classes!")
        return False


def check_model_loading(checkpoint_path: Path):
    """Test if model can be loaded from checkpoint."""
    print("\n" + "=" * 60)
    print("MODEL LOADING TEST")
    print("=" * 60)
    
    try:
        import torch
    except ModuleNotFoundError:
        print("\n✗ PyTorch not installed. Cannot test model loading.")
        print("  This is expected on the local laptop (CPU-only, no PyTorch).")
        return None
    
    try:
        from food_vision.inference import load_v3_model, CheckpointNotFoundError
        
        print(f"\nLoading checkpoint: {checkpoint_path}")
        loaded = load_v3_model(str(checkpoint_path))
        
        print(f"\n✓ Model loaded successfully!")
        print(f"  Model name: {loaded.model_name}")
        print(f"  Model version: {loaded.model_version}")
        print(f"  Dataset version: {loaded.dataset_version}")
        print(f"  Epoch: {loaded.epoch}")
        print(f"  Class order: {loaded.class_order}")
        
        return loaded
    
    except CheckpointNotFoundError as e:
        print(f"\n✗ Checkpoint not found: {e}")
        return None
    except Exception as e:
        print(f"\n✗ Failed to load model: {e}")
        import traceback
        traceback.print_exc()
        return None


def test_inference_on_synthetic_image(loaded_model: Any):
    """Test inference on a synthetic test image."""
    print("\n" + "=" * 60)
    print("INFERENCE TEST (Synthetic Image)")
    print("=" * 60)
    
    if loaded_model is None:
        print("\n✗ No loaded model available.")
        return None
    
    try:
        import torch
        from PIL import Image
        import io
        from food_vision.inference import predict_image
        
        # Create a synthetic test image (solid color)
        img = Image.new("RGB", (224, 224), color=(128, 128, 128))
        
        print("\nRunning inference on synthetic 224x224 gray image...")
        result = predict_image(loaded_model, img)
        
        print(f"\n✓ Inference successful!")
        print(f"  Predicted class: {result['predicted_class']}")
        print(f"  Raw confidence: {result['raw_confidence']:.4f}")
        print(f"  Uncertainty: {result['uncertainty_status']}")
        print(f"  Is calibrated: {result['is_calibrated']}")
        print(f"  Class scores: {result['class_scores']}")
        
        return result
    
    except Exception as e:
        print(f"\n✗ Inference failed: {e}")
        import traceback
        traceback.print_exc()
        return None


def run_existing_tests():
    """Run existing pytest tests for inference."""
    print("\n" + "=" * 60)
    print("RUNNING EXISTING TESTS")
    print("=" * 60)
    
    try:
        import subprocess
        result = subprocess.run(
            [sys.executable, "-m", "pytest", "tests/test_inference.py", "-v"],
            cwd=str(PACKAGE_ROOT),
            capture_output=True,
            text=True,
        )
        print(result.stdout)
        if result.returncode == 0:
            print("\n✓ All tests passed!")
        else:
            print("\n✗ Some tests failed:")
            print(result.stderr)
        return result.returncode == 0
    except Exception as e:
        print(f"\n✗ Failed to run tests: {e}")
        return False


def main():
    print("=" * 60)
    print("FOODLOOP V3 CHECKPOINT VERIFICATION")
    print("=" * 60)
    
    # Default checkpoint path
    checkpoint_path = Path(
        "C:/Users/ASUS/FoodLoop-data/food-vision-models/v3-frozen-epoch3/best_checkpoint.pt"
    )
    
    # Step 1: Check file existence
    print("\n[1] Checking checkpoint file...")
    info = check_checkpoint_file(checkpoint_path)
    
    if info.exists:
        print(f"  ✓ File exists: {checkpoint_path}")
        print(f"  ✓ Size: {info.size_mb} MB")
    else:
        print(f"  ✗ File not found: {checkpoint_path}")
        print("\nTrying alternative path...")
        alt_path = Path("C:/Users/ASUS/FoodLoop-data/food-vision-models/v3-frozen-epoch3/best.pt")
        info = check_checkpoint_file(alt_path)
        if info.exists:
            checkpoint_path = alt_path
            print(f"  ✓ Found at: {checkpoint_path}")
            print(f"  ✓ Size: {info.size_mb} MB")
        else:
            print("  ✗ Checkpoint not found in any location.")
            print("\nCannot proceed with verification.")
            return
    
    # Step 2: Verify class order consistency
    print("\n[2] Verifying class order consistency...")
    class_order_ok = verify_class_order_consistency()
    
    # Step 3: Inspect checkpoint structure
    print("\n[3] Inspecting checkpoint structure...")
    info = inspect_checkpoint_structure(checkpoint_path)
    
    if info.error:
        print(f"  ✗ Error: {info.error}")
    else:
        print(f"  ✓ Epoch: {info.epoch}")
        print(f"  ✓ Has model_state_dict: {info.has_model_state}")
        print(f"  ✓ Has optimizer_state_dict: {info.has_optimizer_state}")
        print(f"  ✓ Has config: {info.has_config}")
        print(f"  ✓ Has history: {info.has_history}")
        
        if info.classes:
            print(f"  ✓ Classes in checkpoint: {info.classes}")
        else:
            print("  ! No 'classes' field in checkpoint (will use default)")
        
        if info.class_to_idx:
            print(f"  ✓ class_to_idx in checkpoint: {info.class_to_idx}")
        else:
            print("  ! No 'class_to_idx' field in checkpoint (will use default)")
    
    # Step 4: Test model loading (requires PyTorch)
    print("\n[4] Testing model loading...")
    loaded_model = check_model_loading(checkpoint_path)
    
    # Step 5: Test inference (requires PyTorch)
    print("\n[5] Testing inference...")
    if loaded_model:
        test_inference_on_synthetic_image(loaded_model)
    else:
        print("  Skipped (no loaded model)")
    
    # Step 6: Run existing tests
    print("\n[6] Running existing tests...")
    run_existing_tests()
    
    # Summary
    print("\n" + "=" * 60)
    print("SUMMARY")
    print("=" * 60)
    
    issues = []
    
    if not info.exists:
        issues.append("Checkpoint file not found")
    
    if not class_order_ok:
        issues.append("CRITICAL: Class order mismatch between training and inference")
    
    if info.error and "PyTorch" not in info.error:
        issues.append(f"Checkpoint loading error: {info.error}")
    
    if issues:
        print("\nIssues found:")
        for i, issue in enumerate(issues, 1):
            print(f"  {i}. {issue}")
    else:
        print("\n✓ No critical issues found.")
    
    print("\nNext steps:")
    if not class_order_ok:
        print("  1. FIX: Align V3_CLASS_ORDER in inference.py with CANONICAL_LABELS in training_spec.py")
        print("  2. Re-run verification after fix")
    else:
        print("  1. Proceed with inference testing on real images")


if __name__ == "__main__":
    main()
