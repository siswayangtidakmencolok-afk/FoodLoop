// Server-side client for the FoodLoop Food Vision V3 ONNX inference service.
// Never imported by browser components; all env vars are server-only.
import { MAX_IMAGE_BYTES } from "@/lib/food-image";

export const FOOD_VISION_CLASSES = ["fresh", "rotten", "semi_fresh"] as const;
export type FoodVisionClass = (typeof FOOD_VISION_CLASSES)[number];
export type UncertaintyStatus = "low" | "medium" | "high";

export type FoodVisionErrorCode =
  | "not_configured"
  | "invalid_image"
  | "image_too_large"
  | "model_unavailable"
  | "service_unavailable"
  | "unauthorized"
  | "warming_up"
  | "timeout"
  | "invalid_response"
  | "inference_failed";

export type FoodVisionPrediction = {
  model_name: string;
  model_version: string;
  dataset_version: string;
  runtime: string;
  predicted_class: FoodVisionClass;
  raw_confidence: number;
  is_calibrated: false;
  confidence_note: string;
  uncertainty_status: UncertaintyStatus;
  class_scores: Record<FoodVisionClass, number>;
  inference_time_ms: number;
  limitations: string[];
};

export type FoodVisionResult =
  | { ok: true; prediction: FoodVisionPrediction }
  | { ok: false; error: FoodVisionErrorCode; message: string; retryAfterSeconds?: number };

export type FoodVisionConfig = {
  baseUrl: string;
  apiKey?: string;
  target: "local" | "cloud";
};

/** Budget for the single inference request itself. */
const DEFAULT_TIMEOUT_MS = 10_000;
/**
 * Budget for the cold-start readiness probe (``GET /health``).
 *
 * A Render Free instance that spun down needs ~1 minute to boot, which is far beyond what a
 * serverless function may hold open. Rather than raising the inference timeout past the
 * platform limit, the probe fails fast and the request reports ``warming_up`` so the caller
 * retries after ``COLD_START_RETRY_AFTER_SECONDS``.
 */
const COLD_START_PROBE_TIMEOUT_MS = 2_500;
const COLD_START_RETRY_AFTER_SECONDS = 20;
/** Upper bound for the probe + inference pair, kept well inside any Vercel function limit. */
export const MAX_REQUEST_BUDGET_MS = COLD_START_PROBE_TIMEOUT_MS + DEFAULT_TIMEOUT_MS;
export const COLD_START_RETRY_AFTER = COLD_START_RETRY_AFTER_SECONDS;
export const COLD_START_PROBE_BUDGET_MS = COLD_START_PROBE_TIMEOUT_MS;

const ERROR_MESSAGES: Record<FoodVisionErrorCode, string> = {
  not_configured: "Layanan Food Vision V3 belum dikonfigurasi di server.",
  invalid_image: "Pilih satu foto JPG, PNG, atau WebP yang valid.",
  image_too_large: "Ukuran foto maksimal 4 MB.",
  model_unavailable: "Model Food Vision V3 belum siap di layanan inferensi.",
  service_unavailable: "Layanan Food Vision V3 tidak dapat dihubungi saat ini.",
  unauthorized: "Kunci API layanan Food Vision V3 tidak valid. Periksa FOOD_VISION_API_KEY di server.",
  warming_up: "Layanan Food Vision V3 sedang disiapkan. Coba lagi sekitar 20 detik lagi.",
  timeout: "Layanan Food Vision V3 terlalu lama merespons.",
  invalid_response: "Respons layanan Food Vision V3 tidak valid.",
  inference_failed: "Inferensi Food Vision V3 gagal dijalankan.",
};

export function foodVisionErrorMessage(code: FoodVisionErrorCode): string {
  return ERROR_MESSAGES[code];
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Select local URL in development/test and cloud URL in production.
 * Never falls back to localhost in production.
 */
export function resolveFoodVisionConfig(
  env: Record<string, string | undefined> = process.env,
): { ok: true; config: FoodVisionConfig } | { ok: false; error: "not_configured" } {
  const isProd = env.NODE_ENV === "production";
  const target: "local" | "cloud" = isProd ? "cloud" : "local";
  const rawUrl = (isProd ? env.FOOD_VISION_CLOUD_URL : env.FOOD_VISION_LOCAL_URL)?.trim() ?? "";

  if (!rawUrl || !isHttpUrl(rawUrl)) {
    return { ok: false, error: "not_configured" };
  }

  const apiKey = env.FOOD_VISION_API_KEY?.trim() || undefined;
  return {
    ok: true,
    config: {
      baseUrl: rawUrl.replace(/\/+$/, ""),
      apiKey,
      target,
    },
  };
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function parseFoodVisionPrediction(raw: unknown): FoodVisionPrediction | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (obj.ok !== true) return null;

  if (
    typeof obj.model_name !== "string" ||
    typeof obj.model_version !== "string" ||
    typeof obj.dataset_version !== "string" ||
    typeof obj.runtime !== "string" ||
    typeof obj.confidence_note !== "string"
  ) {
    return null;
  }

  if (!FOOD_VISION_CLASSES.includes(obj.predicted_class as FoodVisionClass)) return null;
  if (!["low", "medium", "high"].includes(String(obj.uncertainty_status))) return null;
  if (obj.is_calibrated !== false) return null;
  if (!isFiniteNumber(obj.raw_confidence) || obj.raw_confidence < 0 || obj.raw_confidence > 1) return null;
  if (!isFiniteNumber(obj.inference_time_ms) || obj.inference_time_ms < 0) return null;

  const scores = obj.class_scores;
  if (!scores || typeof scores !== "object") return null;
  const scoreRec = scores as Record<string, unknown>;
  for (const cls of FOOD_VISION_CLASSES) {
    if (!isFiniteNumber(scoreRec[cls]) || (scoreRec[cls] as number) < 0 || (scoreRec[cls] as number) > 1) {
      return null;
    }
  }

  if (!Array.isArray(obj.limitations) || !obj.limitations.every((x) => typeof x === "string")) {
    return null;
  }

  return {
    model_name: obj.model_name,
    model_version: obj.model_version,
    dataset_version: obj.dataset_version,
    runtime: obj.runtime,
    predicted_class: obj.predicted_class as FoodVisionClass,
    raw_confidence: obj.raw_confidence,
    is_calibrated: false,
    confidence_note: obj.confidence_note,
    uncertainty_status: obj.uncertainty_status as UncertaintyStatus,
    class_scores: {
      fresh: scoreRec.fresh as number,
      rotten: scoreRec.rotten as number,
      semi_fresh: scoreRec.semi_fresh as number,
    },
    inference_time_ms: obj.inference_time_ms,
    limitations: obj.limitations as string[],
  };
}

export type FoodVisionServiceStatus = "ready" | "warming_up" | "unavailable";

/**
 * Probe ``GET /health`` with a short, fail-fast budget.
 *
 * This is what keeps the feature inside the platform function limit: instead of holding a
 * request open for the ~60 s Render Free boot, the probe gives up after
 * ``COLD_START_PROBE_TIMEOUT_MS`` and the caller is told to retry.
 *
 * A sleeping Render instance refuses connections or times out, so a network failure means
 * "still booting". An HTTP response with our own ``status: "unavailable"`` body means the
 * process is up but the ONNX model failed to load, which retrying cannot fix.
 */
export async function probeFoodVisionService(
  config: FoodVisionConfig,
  timeoutMs: number = COLD_START_PROBE_TIMEOUT_MS,
): Promise<FoodVisionServiceStatus> {
  const headers: Record<string, string> = {};
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.baseUrl}/health`, { method: "GET", headers, signal: controller.signal });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const health = body && typeof body === "object" ? (body as Record<string, unknown>) : {};

    if (response.ok) return health.model_loaded === true ? "ready" : "warming_up";
    // Our service answered: it is running, so a retry will not reload a broken model.
    if (health.status === "unavailable" || health.model_loaded === false) return "unavailable";
    // Platform-level 502/503/504 while the instance boots.
    return "warming_up";
  } catch {
    return "warming_up";
  } finally {
    clearTimeout(timer);
  }
}

export async function predictFoodVision(params: {
  bytes: Uint8Array;
  mimeType: string;
  config: FoodVisionConfig;
  timeoutMs?: number;
  /**
   * Opt-in readiness probe. The route enables it for the cloud target only: a local
   * loopback service is always warm, so probing would add a pointless round trip.
   */
  probeHealth?: boolean;
  probeTimeoutMs?: number;
}): Promise<FoodVisionResult> {
  const {
    bytes,
    mimeType,
    config,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    probeHealth,
    probeTimeoutMs = COLD_START_PROBE_TIMEOUT_MS,
  } = params;
  if (bytes.length === 0) return { ok: false, error: "invalid_image", message: foodVisionErrorMessage("invalid_image") };
  if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: "image_too_large", message: foodVisionErrorMessage("image_too_large") };

  const form = new FormData();
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  form.append("image", new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: mimeType }), `upload.${ext}`);

  const headers: Record<string, string> = {};
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

  // A spun-down Render Free instance refuses connections for ~1 minute. Probing first keeps
  // the total request time bounded instead of burning the inference timeout on a dead socket.
  if (probeHealth === true) {
    const status = await probeFoodVisionService(config, probeTimeoutMs);
    if (status === "warming_up") {
      const code: FoodVisionErrorCode = "warming_up";
      return { ok: false, error: code, message: foodVisionErrorMessage(code), retryAfterSeconds: COLD_START_RETRY_AFTER_SECONDS };
    }
    if (status === "unavailable") {
      const code: FoodVisionErrorCode = "model_unavailable";
      return { ok: false, error: code, message: foodVisionErrorMessage(code) };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/predict`, {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
    const code: FoodVisionErrorCode = isAbort ? "timeout" : "service_unavailable";
    return { ok: false, error: code, message: foodVisionErrorMessage(code) };
  } finally {
    clearTimeout(timer);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { ok: false, error: "invalid_response", message: foodVisionErrorMessage("invalid_response") };
  }

  if (!response.ok) {
    const errObj = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const remoteCode = typeof errObj.error === "string" ? errObj.error : "";
    const mapped: FoodVisionErrorCode =
      remoteCode === "unauthorized" || response.status === 401
        ? "unauthorized"
        : remoteCode === "model_unavailable" || response.status === 503
          ? "model_unavailable"
          : remoteCode === "invalid_image" || response.status === 400
            ? "invalid_image"
            : remoteCode === "image_too_large" || response.status === 413
              ? "image_too_large"
              : "inference_failed";
    return { ok: false, error: mapped, message: foodVisionErrorMessage(mapped) };
  }

  const parsed = parseFoodVisionPrediction(body);
  if (!parsed) {
    return { ok: false, error: "invalid_response", message: foodVisionErrorMessage("invalid_response") };
  }

  return { ok: true, prediction: parsed };
}
