// POST /api/food-vision/predict — proxy server-to-server ke layanan ONNX Food Vision V3.
// Server-side saja. URL layanan dan API key tidak pernah dikirim ke browser.
import { MAX_IMAGE_BYTES, validateImage } from "@/lib/food-image";
import {
  foodVisionErrorMessage,
  predictFoodVision,
  resolveFoodVisionConfig,
  type FoodVisionErrorCode,
  type FoodVisionResult,
} from "@/lib/food-vision-client";

const MAX_BODY_BYTES = MAX_IMAGE_BYTES + 64 * 1024;

// Deliberately bounded, not raised to the platform maximum: the cold-start probe already
// fails fast at 2.5 s and inference is capped at 10 s, so ~13 s covers the worst case.
export const maxDuration = 30;

function fail(error: FoodVisionErrorCode, status: number) {
  return Response.json({ ok: false, error, message: foodVisionErrorMessage(error) } satisfies FoodVisionResult, { status });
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

  const bytes = new Uint8Array(await file.arrayBuffer());
  const checked = validateImage(bytes);
  if (!checked.ok) {
    const code: FoodVisionErrorCode = checked.error === "image_too_large" ? "image_too_large" : "invalid_image";
    return fail(code, code === "image_too_large" ? 413 : 400);
  }

  const resolved = resolveFoodVisionConfig();
  if (!resolved.ok) return fail("not_configured", 503);

  const result = await predictFoodVision({
    bytes,
    mimeType: checked.image.mimeType,
    config: resolved.config,
    // A cloud instance can be spun down; the local one is always warm.
    probeHealth: resolved.config.target === "cloud",
  });

  if (!result.ok) {
    const status =
      result.error === "warming_up"
        ? 503
        : result.error === "timeout"
          ? 504
          : result.error === "unauthorized"
            ? 502
            : result.error === "model_unavailable" || result.error === "service_unavailable"
              ? 503
              : result.error === "invalid_image"
                ? 400
                : result.error === "image_too_large"
                  ? 413
                  : 502;
    const headers: Record<string, string> = {};
    if (result.error === "warming_up" && result.retryAfterSeconds) {
      headers["Retry-After"] = String(result.retryAfterSeconds);
    }
    return Response.json(result, { status, headers });
  }

  return Response.json(result, { status: 200 });
}
