// Unit tests for unified parallel Food Check workflow (including cold-start retry policy).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runFoodCheckWorkflow } from "@/lib/food-check-workflow";

const SAMPLE_FILE = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "sample.png", { type: "image/png" });

const CV_OK = {
  ok: true,
  prediction: {
    model_name: "foodloop-freshness-classifier",
    model_version: "0.3.0-frozen-epoch3-onnx",
    dataset_version: "AgriFreshNET-prepared-v2",
    runtime: "onnxruntime-cpu",
    predicted_class: "semi_fresh",
    raw_confidence: 0.81,
    is_calibrated: false,
    confidence_note: "Uncalibrated raw softmax score; not a probability of food safety.",
    uncertainty_status: "medium",
    class_scores: { fresh: 0.1, rotten: 0.09, semi_fresh: 0.81 },
    inference_time_ms: 14.5,
    limitations: ["Visual appearance cannot establish microbiological safety."],
  },
};

const AI_OK = {
  ok: true,
  model: "foodloop-primary",
  analysis: {
    is_food: true,
    food_identification: "Pisang",
    visible_condition: "Tampak bercak kecokelatan.",
    visual_indicators: ["Bercak cokelat pada kulit"],
    possible_concerns: ["Kemungkinan mulai terlalu matang"],
    confidence_or_uncertainty: { level: "sedang", reason: "Pencahayaan cukup." },
    recommended_action: ["Periksa tekstur sebelum diolah."],
    limitations: ["Bau dan suhu simpan tidak terlihat di foto."],
  },
};

/** Penghitung panggilan per endpoint + penangkap durasi tunggu retry; sleep tidak benar-benar menunggu. */
function tracker() {
  const calls = { cv: 0, ai: 0 };
  const sleeps: number[] = [];
  return {
    calls,
    sleeps,
    sleepImpl: async (ms: number) => {
      sleeps.push(ms);
    },
  };
}

function warmingUp(retryAfterSeconds?: number) {
  const body: Record<string, unknown> = {
    ok: false,
    error: "warming_up",
    message: "Layanan Food Vision V3 sedang disiapkan. Coba lagi sekitar 20 detik lagi.",
  };
  if (retryAfterSeconds !== undefined) body.retryAfterSeconds = retryAfterSeconds;
  return body;
}

test("both CV and AI succeed and Decision Support receives CV prediction", async () => {
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) return new Response(JSON.stringify(CV_OK), { status: 200 });
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch);
  assert.equal(res.cv.ok, true);
  assert.equal(res.ai.ok, true);
  assert.equal(res.decision.cv_available, true);
  assert.equal(res.decision.prediction_uncertainty.raw_confidence, 0.81);
  assert.ok(res.decision.visual_condition_summary.includes("semi_fresh"));
});

test("CV fails and AI succeeds: Decision Support marks CV unavailable", async () => {
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      return new Response(JSON.stringify({ ok: false, error: "service_unavailable", message: "CV mati" }), { status: 503 });
    }
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch);
  assert.equal(res.cv.ok, false);
  assert.equal(res.ai.ok, true);
  assert.equal(res.decision.cv_available, false);
  assert.equal(res.decision.prediction_uncertainty.status, "unavailable");
});

test("AI fails and CV succeeds: CV and Decision Support remain usable", async () => {
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) return new Response(JSON.stringify(CV_OK), { status: 200 });
    throw new TypeError("AI network down");
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch);
  assert.equal(res.cv.ok, true);
  assert.equal(res.ai.ok, false);
  assert.equal(res.decision.cv_available, true);
});

test("both services fail: Decision Support still returns safe deterministic guidance", async () => {
  const mockFetch = (async () => {
    throw new TypeError("offline");
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch);
  assert.equal(res.cv.ok, false);
  assert.equal(res.ai.ok, false);
  assert.equal(res.decision.cv_available, false);
  assert.ok(res.decision.recommended_actions.length >= 1);
});

test("invalid image error from both endpoints is preserved without fabricating results", async () => {
  const mockFetch = (async () =>
    new Response(JSON.stringify({ ok: false, error: "invalid_image", message: "Format tidak valid." }), { status: 400 })) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch);
  assert.equal(res.cv.ok, false);
  assert.equal(res.ai.ok, false);
  assert.equal(res.decision.cv_available, false);
});

test("CV warming_up retries once with retryAfterSeconds and then succeeds", async () => {
  const t = tracker();
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      t.calls.cv += 1;
      if (t.calls.cv === 1) return new Response(JSON.stringify(warmingUp(5)), { status: 503 });
      return new Response(JSON.stringify(CV_OK), { status: 200 });
    }
    t.calls.ai += 1;
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch, t.sleepImpl);
  assert.equal(res.cv.ok, true);
  assert.equal(res.cv.prediction?.predicted_class, "semi_fresh");
  assert.equal(res.ai.ok, true);
  assert.equal(res.decision.cv_available, true);
  assert.equal(t.calls.cv, 2);
  assert.equal(t.calls.ai, 1);
  assert.deepEqual(t.sleeps, [5000]);
});

test("CV warming_up without retryAfterSeconds waits the 20s default once", async () => {
  const t = tracker();
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      t.calls.cv += 1;
      // Kedua respons warming tanpa field: retry tetap satu kali, lalu gagal permanen.
      return new Response(JSON.stringify(warmingUp()), { status: 503 });
    }
    t.calls.ai += 1;
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch, t.sleepImpl);
  assert.equal(res.cv.ok, false);
  assert.equal(res.cv.error, "warming_up");
  assert.equal(res.ai.ok, true);
  assert.equal(res.decision.cv_available, false);
  assert.equal(t.calls.cv, 2);
  assert.equal(t.calls.ai, 1);
  // Field tidak tersedia -> satu-satunya jeda memakai default tepat 20.000 ms.
  assert.deepEqual(t.sleeps, [20000]);
});

test("CV warming_up with retryAfterSeconds=45 on the first response clamps the wait to 20s", async () => {
  const t = tracker();
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      t.calls.cv += 1;
      // Respons warming PERTAMA membawa retryAfterSeconds=45; jeda wajib dibatasi 20.000 ms.
      if (t.calls.cv === 1) return new Response(JSON.stringify(warmingUp(45)), { status: 503 });
      return new Response(JSON.stringify(CV_OK), { status: 200 });
    }
    t.calls.ai += 1;
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch, t.sleepImpl);
  assert.equal(res.cv.ok, true);
  assert.equal(res.cv.prediction?.predicted_class, "semi_fresh");
  assert.equal(res.ai.ok, true);
  assert.equal(res.decision.cv_available, true);
  assert.equal(t.calls.cv, 2);
  assert.equal(t.calls.ai, 1);
  assert.deepEqual(t.sleeps, [20000]);
});

test("CV error other than warming_up is never retried", async () => {
  const t = tracker();
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      t.calls.cv += 1;
      return new Response(JSON.stringify({ ok: false, error: "invalid_image", message: "Format tidak valid." }), { status: 400 });
    }
    t.calls.ai += 1;
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch, t.sleepImpl);
  assert.equal(res.cv.ok, false);
  assert.equal(res.cv.error, "invalid_image");
  assert.equal(t.calls.cv, 1);
  assert.equal(t.sleeps.length, 0);
});

test("AI finishes first while CV is still inside its retry wait", async () => {
  const events: string[] = [];
  const calls = { cv: 0, ai: 0 };
  const mockFetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.endsWith("/api/food-vision/predict")) {
      calls.cv += 1;
      events.push("cv-call");
      if (calls.cv === 1) return new Response(JSON.stringify(warmingUp(20)), { status: 503 });
      return new Response(JSON.stringify(CV_OK), { status: 200 });
    }
    calls.ai += 1;
    events.push("ai-done");
    return new Response(JSON.stringify(AI_OK), { status: 200 });
  }) as typeof fetch;

  const sleepImpl = async () => {
    events.push("cv-retry-wait");
  };

  const res = await runFoodCheckWorkflow(SAMPLE_FILE, mockFetch, sleepImpl);
  assert.equal(res.ai.ok, true);
  assert.equal(res.cv.ok, true);
  assert.equal(res.decision.cv_available, true);
  assert.equal(calls.cv, 2);
  assert.equal(calls.ai, 1);
  // AI sudah selesai sebelum jeda retry CV dimulai: jalur AI tidak pernah menunggu CV.
  assert.ok(events.indexOf("ai-done") < events.indexOf("cv-retry-wait"));
});
