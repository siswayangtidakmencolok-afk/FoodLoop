// Orkestrasi paralel Food Check: Food Vision V3 (ONNX) + AI Analyze + Decision Support deterministik.
// CV boleh mencoba ulang SEKALI ketika server masih menyala (warming_up); AI tidak pernah menunggu retry itu.
import { buildFoodCheckDecision, type FoodCheckDecision } from "@/lib/food-check-decision";
import type { FoodImageResponse } from "@/lib/food-image";
import type { FoodVisionResult } from "@/lib/food-vision-client";

export type FoodCheckWorkflowResult = {
  cv: FoodVisionResult;
  ai: FoodImageResponse;
  decision: FoodCheckDecision;
};

/** Default dan batas maksimum tunggu retry cold-start CV, keduanya 20 detik. */
const CV_WARMING_RETRY_MAX_SECONDS = 20;

/** `retryAfterSeconds` dipakai apa adanya bila valid; selain itu (hilang, <=0, NaN) jatuh ke default, dan tidak pernah melewati batas. */
function retryDelaySeconds(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(value, CV_WARMING_RETRY_MAX_SECONDS)
    : CV_WARMING_RETRY_MAX_SECONDS;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function postImage<T>(
  url: string,
  file: File,
  fetchImpl: typeof fetch,
  fallbackError: T,
): Promise<T> {
  try {
    const form = new FormData();
    form.append("image", file);
    const res = await fetchImpl(url, { method: "POST", body: form });
    return (await res.json()) as T;
  } catch {
    return fallbackError;
  }
}

/**
 * Panggilan CV dengan satu retry khusus cold-start. Hanya `error === "warming_up"` yang
 * diulang; error lain (validasi gambar, model gagal dimuat, 4xx/5xx lain) dikembalikan
 * apa adanya supaya kegagalan permanen tidak memperlambat jawaban ke pengguna.
 */
async function classifyWithWarmingRetry(
  file: File,
  fetchImpl: typeof fetch,
  sleepImpl: (ms: number) => Promise<void>,
): Promise<FoodVisionResult> {
  const fallback: FoodVisionResult = {
    ok: false,
    error: "service_unavailable",
    message: "Tidak dapat menghubungi layanan Food Vision V3.",
  };

  const first = await postImage<FoodVisionResult>("/api/food-vision/predict", file, fetchImpl, fallback);
  if (first.ok || first.error !== "warming_up") return first;

  await sleepImpl(retryDelaySeconds(first.retryAfterSeconds) * 1000);
  return postImage<FoodVisionResult>("/api/food-vision/predict", file, fetchImpl, fallback);
}

export async function runFoodCheckWorkflow(
  file: File,
  fetchImpl: typeof fetch = fetch,
  sleepImpl: (ms: number) => Promise<void> = defaultSleep,
): Promise<FoodCheckWorkflowResult> {
  const aiFallback: FoodImageResponse = {
    ok: false,
    error: "ai_network",
    message: "Tidak dapat menghubungi server FoodLoop. Periksa koneksi lalu coba lagi.",
  };

  // AI tetap satu panggilan paralel tanpa mengetahui retry CV; kegagalan salah satu
  // tidak menular ke satunya karena masing-masing punya fallback sendiri.
  const [cv, ai] = await Promise.all([
    classifyWithWarmingRetry(file, fetchImpl, sleepImpl),
    postImage<FoodImageResponse>("/api/food-image/analyze", file, fetchImpl, aiFallback),
  ]);

  const decision = buildFoodCheckDecision({
    cvPrediction: cv.ok ? cv.prediction : null,
  });

  return { cv, ai, decision };
}
