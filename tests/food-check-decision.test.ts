// Unit tests for deterministic Food Check decision support (AI-independent).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildFoodCheckDecision,
  validateStorageHistory,
  type StorageReferenceRule,
} from "@/lib/food-check-decision";
import type { FoodVisionPrediction } from "@/lib/food-vision-client";

function makePrediction(
  predicted_class: FoodVisionPrediction["predicted_class"],
  raw_confidence = 0.88,
): FoodVisionPrediction {
  return {
    model_name: "foodloop-freshness-classifier",
    model_version: "0.3.0-frozen-epoch3-onnx",
    dataset_version: "AgriFreshNET-prepared-v2",
    runtime: "onnxruntime-cpu",
    predicted_class,
    raw_confidence,
    is_calibrated: false,
    confidence_note: "Uncalibrated raw softmax score; not a probability of food safety.",
    uncertainty_status: raw_confidence >= 0.85 ? "low" : "medium",
    class_scores: { fresh: 0.1, rotten: 0.1, semi_fresh: 0.8 },
    inference_time_ms: 15.2,
    limitations: ["Visual appearance cannot establish microbiological safety."],
  };
}

const SAMPLE_REFS: StorageReferenceRule[] = [
  {
    referenceId: "usda-banana-room-v1",
    foodType: "banana",
    storageLocation: "room",
    minDays: 2,
    maxDays: 5,
    guidance: "Simpan di suhu ruang sejuk terpisah dari bahan yang sensitif etilen.",
    sourceName: "USDA FoodKeeper Reference",
  },
];

test("missing CV prediction returns explicit unavailable state and never fabricates", () => {
  const decision = buildFoodCheckDecision({ cvPrediction: null });
  assert.equal(decision.cv_available, false);
  assert.equal(decision.prediction_uncertainty.status, "unavailable");
  assert.equal(decision.prediction_uncertainty.raw_confidence, null);
  assert.equal(decision.shelf_life_estimate, null);
  assert.ok(decision.recommended_actions.length >= 1);
});

test("fresh, semi_fresh, and rotten predictions preserve uncalibrated confidence", () => {
  for (const cls of ["fresh", "semi_fresh", "rotten"] as const) {
    const decision = buildFoodCheckDecision({ cvPrediction: makePrediction(cls, 0.77) });
    assert.equal(decision.cv_available, true);
    assert.equal(decision.prediction_uncertainty.is_calibrated, false);
    assert.equal(decision.prediction_uncertainty.raw_confidence, 0.77);
    assert.ok(decision.visual_condition_summary.includes(cls));
    assert.equal(decision.food_identity.value, null);
    assert.equal(decision.food_identity.source, "unknown");
  }
});

test("storage history validation rejects invalid dates, impossible order, and bad room-temp hours", () => {
  const badDate = validateStorageHistory({ purchaseDate: "2026-02-30" });
  assert.equal(badDate.ok, false);

  const badOrder = validateStorageHistory({
    purchaseDate: "2026-12-10",
    openedDate: "2026-12-08",
  });
  assert.equal(badOrder.ok, false);
  if (!badOrder.ok) assert.ok(badOrder.errors.openedDate);

  const negHours = validateStorageHistory({ hoursAtRoomTemp: -1 });
  assert.equal(negHours.ok, false);

  const hugeHours = validateStorageHistory({ hoursAtRoomTemp: 9999 });
  assert.equal(hugeHours.ok, false);

  const valid = validateStorageHistory({
    purchaseDate: "2026-12-18",
    openedDate: "2026-12-19",
    storageLocation: "room",
    hoursAtRoomTemp: 4,
    handlingNotes: "  Wadah terbuka  ",
  });
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.value.handlingNotes, "Wadah terbuka");
});

test("shelf-life estimate is null when identity or reference is missing, and populated when supported", () => {
  const noIdentity = buildFoodCheckDecision({
    cvPrediction: makePrediction("semi_fresh"),
    storageHistory: { storageLocation: "room", hoursAtRoomTemp: 3 },
    storageReferences: SAMPLE_REFS,
  });
  assert.equal(noIdentity.shelf_life_estimate, null);
  assert.ok(noIdentity.storage_risk_flags.includes("paparan_suhu_ruang_lama"));
  assert.ok(noIdentity.storage_risk_flags.includes("kondisi_menurun_di_suhu_ruang"));

  const noRef = buildFoodCheckDecision({
    cvPrediction: makePrediction("fresh"),
    storageHistory: { storageLocation: "fridge" },
    verifiedFoodIdentity: "banana",
    storageReferences: SAMPLE_REFS,
  });
  assert.equal(noRef.shelf_life_estimate, null);

  const supported = buildFoodCheckDecision({
    cvPrediction: makePrediction("fresh"),
    storageHistory: { storageLocation: "room" },
    verifiedFoodIdentity: "Banana",
    storageReferences: SAMPLE_REFS,
  });
  assert.ok(supported.shelf_life_estimate !== null);
  assert.equal(supported.shelf_life_estimate?.reference_id, "usda-banana-room-v1");
  assert.equal(supported.shelf_life_estimate?.min_days, 2);
  assert.equal(supported.shelf_life_estimate?.max_days, 5);
  assert.ok(supported.evidence_references.includes("ref:usda-banana-room-v1"));
});
