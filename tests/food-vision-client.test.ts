// Tests for Food Vision V3 hybrid client and POST /api/food-vision/predict.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { predictFoodVision, resolveFoodVisionConfig } from "@/lib/food-vision-client";
import { POST } from "@/app/api/food-vision/predict/route";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["FOOD_VISION_LOCAL_URL", "FOOD_VISION_CLOUD_URL", "FOOD_VISION_API_KEY"]) {
    delete process.env[k];
  }
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

const VALID_BODY = {
  ok: true,
  model_name: "foodloop-freshness-classifier",
  model_version: "0.3.0-frozen-epoch3-onnx",
  dataset_version: "AgriFreshNET-prepared-v2",
  runtime: "onnxruntime-cpu",
  predicted_class: "semi_fresh",
  raw_confidence: 0.78,
  is_calibrated: false,
  confidence_note: "Uncalibrated raw softmax score; not a probability of food safety.",
  uncertainty_status: "medium",
  class_scores: { fresh: 0.12, rotten: 0.10, semi_fresh: 0.78 },
  inference_time_ms: 18.4,
  limitations: ["Visual appearance cannot establish microbiological safety."],
};

test("config selects local in non-production and cloud in production without localhost fallback", () => {
  const local = resolveFoodVisionConfig({
    NODE_ENV: "development",
    FOOD_VISION_LOCAL_URL: "http://127.0.0.1:8000/",
    FOOD_VISION_CLOUD_URL: "https://vision.example.com",
  });
  assert.equal(local.ok, true);
  if (local.ok) {
    assert.equal(local.config.target, "local");
    assert.equal(local.config.baseUrl, "http://127.0.0.1:8000");
  }

  const prodMissing = resolveFoodVisionConfig({
    NODE_ENV: "production",
    FOOD_VISION_LOCAL_URL: "http://127.0.0.1:8000",
  });
  assert.deepEqual(prodMissing, { ok: false, error: "not_configured" });

  const prodOk = resolveFoodVisionConfig({
    NODE_ENV: "production",
    FOOD_VISION_CLOUD_URL: "https://vision.example.com/",
    FOOD_VISION_API_KEY: "secret-key",
  });
  assert.equal(prodOk.ok, true);
  if (prodOk.ok) {
    assert.equal(prodOk.config.target, "cloud");
    assert.equal(prodOk.config.baseUrl, "https://vision.example.com");
    assert.equal(prodOk.config.apiKey, "secret-key");
  }
});

test("local inference request succeeds and sends multipart image", async () => {
  let calledUrl = "";
  let authHeader = "";
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calledUrl = String(url);
    authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization ?? "";
    assert.ok(init?.body instanceof FormData);
    return new Response(JSON.stringify(VALID_BODY), { status: 200 });
  }) as typeof fetch;

  const res = await predictFoodVision({
    bytes: PNG,
    mimeType: "image/png",
    config: { baseUrl: "http://127.0.0.1:8000", target: "local" },
  });
  assert.equal(calledUrl, "http://127.0.0.1:8000/predict");
  assert.equal(authHeader, "");
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.prediction.predicted_class, "semi_fresh");
    assert.equal(res.prediction.is_calibrated, false);
  }
});

test("invalid service response is rejected without fabricating prediction", async () => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ...VALID_BODY, is_calibrated: true }), { status: 200 })) as typeof fetch;

  const res = await predictFoodVision({
    bytes: PNG,
    mimeType: "image/png",
    config: { baseUrl: "http://127.0.0.1:8000", target: "local" },
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.equal(res.error, "invalid_response");
});

test("timeout and unavailable service return explicit errors", async () => {
  globalThis.fetch = (async () => {
    const err = new Error("Aborted");
    err.name = "AbortError";
    throw err;
  }) as typeof fetch;
  const timedOut = await predictFoodVision({
    bytes: PNG,
    mimeType: "image/png",
    config: { baseUrl: "http://127.0.0.1:8000", target: "local" },
  });
  assert.equal(timedOut.ok, false);
  if (!timedOut.ok) assert.equal(timedOut.error, "timeout");

  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  const down = await predictFoodVision({
    bytes: PNG,
    mimeType: "image/png",
    config: { baseUrl: "http://127.0.0.1:8000", target: "local" },
  });
  assert.equal(down.ok, false);
  if (!down.ok) assert.equal(down.error, "service_unavailable");

  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ok: false, error: "model_unavailable" }), { status: 503 })) as typeof fetch;
  const unavail = await predictFoodVision({
    bytes: PNG,
    mimeType: "image/png",
    config: { baseUrl: "http://127.0.0.1:8000", target: "local" },
  });
  assert.equal(unavail.ok, false);
  if (!unavail.ok) assert.equal(unavail.error, "model_unavailable");
});

test("route validates image before config and returns 200 when configured", async () => {
  const upload = (bytes: Uint8Array | null) => {
    const form = new FormData();
    if (bytes) form.append("image", new File([new Uint8Array(bytes)], "test.png"));
    return POST(new Request("http://localhost/api/food-vision/predict", { method: "POST", body: form }));
  };

  assert.equal((await upload(null)).status, 400);
  assert.equal((await upload(new TextEncoder().encode("bad"))).status, 400);
  assert.equal((await upload(PNG)).status, 503);

  process.env.FOOD_VISION_LOCAL_URL = "http://127.0.0.1:8000";
  globalThis.fetch = (async () => new Response(JSON.stringify(VALID_BODY), { status: 200 })) as typeof fetch;
  const okRes = await upload(PNG);
  assert.equal(okRes.status, 200);
  const json = await okRes.json();
  assert.equal(json.ok, true);
  assert.equal(json.prediction.predicted_class, "semi_fresh");
});
