// POST /api/food-image/analyze — analisis kondisi visual foto makanan lewat Ariaseta secara langsung.
// Server-side saja. Foto tidak disimpan; hanya diteruskan ke Ariaseta untuk satu permintaan.
// Jalur ini sengaja tidak memakai LiteLLM: AI Assistant dan RAG tetap memakai LiteLLM.
import { ARIASETA_TIMEOUT_MS, ARIASETA_VISION_MODEL, generateAriasetaJson } from "@/lib/ariaseta";
import {
  buildFoodImageRequest,
  foodImageErrorMessage,
  MAX_IMAGE_BYTES,
  parseFoodImageAnalysis,
  validateImage,
  type FoodImageErrorCode,
  type FoodImageResponse,
} from "@/lib/food-image";

// Ruang untuk overhead multipart di atas batas ukuran foto.
const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 64 * 1024;

function fail(error: FoodImageErrorCode, status: number) {
  return Response.json({ ok: false, error, message: foodImageErrorMessage(error) } satisfies FoodImageResponse, { status });
}

const PROVIDER_ERRORS = ["ai_failed", "ai_incomplete", "ai_auth", "ai_rate_limited", "ai_unavailable", "ai_bad_request", "ai_network", "ai_timeout"] as const;

/** Klien Ariaseta hanya mengembalikan kode ai_*; kode lain dianggap kegagalan umum. */
function toFoodImageError(code: string): FoodImageErrorCode {
  return (PROVIDER_ERRORS as readonly string[]).includes(code) ? (code as FoodImageErrorCode) : "ai_failed";
}

/** Analisis foto memanggil Ariaseta langsung; hanya API key server yang dibutuhkan. */
function visionConfig(env: Record<string, string | undefined> = process.env) {
  const apiKey = env.ARIASETA_API_KEY?.trim();
  if (!apiKey) return null;
  return { apiKey, model: ARIASETA_VISION_MODEL };
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail("image_too_large", 413);
  let file: FormDataEntryValue | null;
  try {
    file = (await request.formData()).get("image");
  } catch {
    return fail("invalid_image", 400);
  }
  if (!(file instanceof File)) return fail("invalid_image", 400);
  if (file.size > MAX_IMAGE_BYTES) return fail("image_too_large", 413);

  const checked = validateImage(new Uint8Array(await file.arrayBuffer()));
  if (!checked.ok) return fail(checked.error, checked.error === "image_too_large" ? 413 : 400);

  const config = visionConfig();
  if (!config) return fail("not_configured", 503);

  const result = await generateAriasetaJson({ ...config, request: buildFoodImageRequest(), image: checked.image, timeoutMs: ARIASETA_TIMEOUT_MS });
  if (!result.ok) return fail(toFoodImageError(result.error), 502);

  const analysis = parseFoodImageAnalysis(result.text);
  if (!analysis.ok) {
    console.warn(`[food-image] jawaban AI ditolak (${analysis.error})`);
    return fail(analysis.error, 502);
  }
  return Response.json({ ok: true, analysis: analysis.value, model: result.servedBy ?? config.model } satisfies FoodImageResponse);
}
