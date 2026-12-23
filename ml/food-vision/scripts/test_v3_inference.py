"""
V3 Inference Test Script

Run this script to test the V3 checkpoint inference on real images.
This script requires PyTorch to be installed.

Usage: python scripts/test_v3_inference.py [--image PATH]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Add src to path
PACKAGE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PACKAGE_ROOT / "src"))


def main():
    parser = argparse.ArgumentParser(description="Test V3 checkpoint inference")
    parser.add_argument(
        "--checkpoint",
        type=str,
        default="C:/Users/ASUS/FoodLoop-data/food-vision-models/v3-frozen-epoch3/best_checkpoint.pt",
        help="Path to checkpoint file",
    )
    parser.add_argument(
        "--image",
        type=str,
        nargs="+",
        help="Path to image file(s) to test",
    )
    args = parser.parse_args()

    print("=" * 60)
    print("FOODLOOP V3 INFERENCE TEST")
    print("=" * 60)

    # Check PyTorch availability
    try:
        import torch
        print(f"\n✓ PyTorch version: {torch.__version__}")
        print(f"  CUDA available: {torch.cuda.is_available()}")
    except ModuleNotFoundError:
        print("\n✗ PyTorch is NOT installed.")
        print("\nThis script requires PyTorch. Install it with:")
        print("  pip install torch torchvision")
        print("\nOr run in Google Colab where PyTorch is pre-installed.")
        return 1

    # Import inference module
    from food_vision.inference import (
        load_v3_model,
        predict_image,
        CheckpointNotFoundError,
        InvalidImageError,
    )
    from food_vision.training_spec import CANONICAL_LABELS
    from PIL import Image

    checkpoint_path = Path(args.checkpoint)

    # Step 1: Load model
    print(f"\n[1] Loading model from: {checkpoint_path}")
    try:
        loaded = load_v3_model(str(checkpoint_path))
        print(f"  ✓ Model loaded successfully")
        print(f"  Model: {loaded.model_name} v{loaded.model_version}")
        print(f"  Epoch: {loaded.epoch}")
        print(f"  Class order: {loaded.class_order}")
    except CheckpointNotFoundError as e:
        print(f"  ✗ Checkpoint not found: {e}")
        return 1
    except Exception as e:
        print(f"  ✗ Failed to load model: {e}")
        return 1

    # Step 2: Report class order
    print("\n[2] Class order...")
    print(f"  CANONICAL_LABELS (dataset vocabulary): {CANONICAL_LABELS}")
    print(f"  Loaded class_order (trained head):     {loaded.class_order}")
    if loaded.class_order == CANONICAL_LABELS:
        print("  ✓ Loaded order matches the dataset vocabulary order")
    else:
        print("  ! Loaded order differs from CANONICAL_LABELS (expected for V3)")
        print("    The trained head's order is authoritative; see README 'Phase 5C'.")

    # Step 3: Run inference
    if args.image:
        print("\n[3] Running inference on provided images...")
        for img_path in args.image:
            img_path = Path(img_path)
            print(f"\n  Image: {img_path}")
            
            if not img_path.is_file():
                print(f"    ✗ File not found")
                continue
            
            try:
                result = predict_image(loaded, img_path)
                print(f"    ✓ Predicted: {result['predicted_class']}")
                print(f"    Confidence: {result['raw_confidence']:.4f} ({result['uncertainty_status']} uncertainty)")
                print(f"    Scores: fresh={result['class_scores']['fresh']:.4f}, "
                      f"semi_fresh={result['class_scores']['semi_fresh']:.4f}, "
                      f"rotten={result['class_scores']['rotten']:.4f}")
            except InvalidImageError as e:
                print(f"    ✗ Invalid image: {e}")
            except Exception as e:
                print(f"    ✗ Error: {e}")
    else:
        print("\n[3] No images provided. Testing with synthetic image...")
        
        # Create synthetic test images
        test_cases = [
            ("Green (fresh-like)", (50, 180, 50)),
            ("Yellow (semi-fresh-like)", (220, 200, 50)),
            ("Brown (rotten-like)", (100, 60, 30)),
        ]
        
        for name, color in test_cases:
            img = Image.new("RGB", (224, 224), color=color)
            result = predict_image(loaded, img)
            print(f"\n  Synthetic {name}:")
            print(f"    Predicted: {result['predicted_class']}")
            print(f"    Confidence: {result['raw_confidence']:.4f}")
    
    print("\n" + "=" * 60)
    print("TEST COMPLETE")
    print("=" * 60)
    return 0


if __name__ == "__main__":
    sys.exit(main())
