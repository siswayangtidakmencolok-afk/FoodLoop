import json
import sys
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from PIL import Image

ROOT = Path(__file__).resolve().parent
MODEL_DIR = ROOT / "models" / "foodvision-v2" / "model"

MODEL_PATH = MODEL_DIR / "foodloop_foodvision_v2.onnx"
METADATA_PATH = MODEL_DIR / "model_metadata.json"

if len(sys.argv) < 2:
    print("Usage: python test_foodvision_local.py <image_path>")
    sys.exit(1)

image_path = Path(sys.argv[1])

if not MODEL_PATH.exists():
    raise FileNotFoundError(MODEL_PATH)

if not METADATA_PATH.exists():
    raise FileNotFoundError(METADATA_PATH)

metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
idx_to_class = {
    int(index): label
    for label, index in metadata["class_to_idx"].items()
}

session = ort.InferenceSession(
    str(MODEL_PATH),
    providers=["CPUExecutionProvider"]
)

def preprocess(path):
    image = Image.open(path).convert("RGB")

    width, height = image.size
    scale = 256 / min(width, height)

    new_width = int(width * scale)
    new_height = int(height * scale)

    image = image.resize(
        (new_width, new_height),
        Image.Resampling.BILINEAR
    )

    left = int(round((new_width - 224) / 2))
    top = int(round((new_height - 224) / 2))

    image = image.crop((left, top, left + 224, top + 224))

    array = np.asarray(image, dtype=np.float32) / 255.0

    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)

    array = (array - mean) / std
    array = np.transpose(array, (2, 0, 1))
    return np.expand_dims(array, axis=0)

print("Model:", metadata["model_name"])
print("Architecture:", metadata["architecture"])
print("Classes:", metadata["dataset_classes"])
print("Provider:", session.get_providers())

input_name = session.get_inputs()[0].name

start = time.perf_counter()
tensor = preprocess(image_path)
preprocess_ms = (time.perf_counter() - start) * 1000

start = time.perf_counter()
outputs = session.run(None, {input_name: tensor})
inference_ms = (time.perf_counter() - start) * 1000

logits = outputs[0][0].astype(np.float64)
shifted = logits - np.max(logits)
probabilities = np.exp(shifted) / np.sum(np.exp(shifted))

top_indices = np.argsort(probabilities)[::-1][:3]

print("\n=== LOCAL FOOD VISION RESULT ===")
print("Image:", image_path.name)
print("Image size:", Image.open(image_path).size)
print("Preprocessing:", round(preprocess_ms, 2), "ms")
print("Inference:", round(inference_ms, 2), "ms")

for rank, index in enumerate(top_indices, 1):
    print(
        f"Top {rank}: {idx_to_class[int(index)]} "
        f"| raw softmax score: {probabilities[index] * 100:.2f}%"
    )

print("\nNOTE: Raw softmax score is NOT calibrated probability.")
