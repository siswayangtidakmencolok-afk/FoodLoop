// Klien Ariaseta langsung (API OpenAI-compatible: POST /v1/chat/completions). Hanya dipakai di server.
// Dipakai khusus Cek Foto (POST /api/food-image/analyze) agar jalur foto tidak bergantung pada proxy LiteLLM.
// AI Assistant dan RAG tetap memakai LiteLLM (src/lib/litellm.ts); modul ini tidak menyentuhnya.
import type { ExplainErrorCode, StructuredJsonRequest } from "@/lib/surplus-explainer";

export const ARIASETA_CHAT_COMPLETIONS_URL = "https://router.ariaseta.com/v1/chat/completions";
export const ARIASETA_VISION_MODEL = "deepseek-v4-flash";
export const ARIASETA_TIMEOUT_MS = 45_000;
const MAX_OUTPUT_TOKENS = 2048;

/**
 * `deepseek-v4-flash` adalah model reasoning. Dengan effort default ia memakai ~1.800-3.300 token untuk
 * reasoning di dalam `max_tokens`, sehingga `finish_reason` menjadi `length` dan JSON terpotong.
 * "none" mematikan reasoning (terukur: reasoning_tokens=0, finish_reason=stop).
 */
const REASONING_EFFORT = "none";

/** Gambar untuk model vision, dikirim sebagai data URL (format `image_url` OpenAI-compatible). */
export type ImageInput = { mimeType: string; base64: string };

export type AriasetaResult = { ok: true; text: string; servedBy?: string } | { ok: false; error: ExplainErrorCode };

export function buildAriasetaChatBody(model: string, request: StructuredJsonRequest, image?: ImageInput) {
  const userContent = image
    ? [
        { type: "text", text: request.input },
        { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.base64}` } },
      ]
    : request.input;
  return {
    model,
    messages: [
      { role: "system", content: request.systemInstruction },
      { role: "user", content: userContent },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "foodloop_response", schema: request.schema },
    },
    max_tokens: MAX_OUTPUT_TOKENS,
    reasoning_effort: REASONING_EFFORT,
  };
}

/** Teks jawaban di choices[0].message.content. finish_reason "length" berarti jawaban terpotong. */
export function extractAriasetaText(json: unknown): { ok: true; text: string } | { ok: false; error: ExplainErrorCode } {
  if (typeof json !== "object" || json === null) return { ok: false, error: "ai_failed" };
  const choice = (json as { choices?: unknown }).choices;
  const first = Array.isArray(choice) ? (choice[0] as { finish_reason?: unknown; message?: { content?: unknown } }) : undefined;
  if (!first) return { ok: false, error: "ai_failed" };
  if (first.finish_reason === "length") return { ok: false, error: "ai_incomplete" };
  const text = typeof first.message?.content === "string" ? first.message.content.trim() : "";
  return text ? { ok: true, text } : { ok: false, error: "ai_failed" };
}

/** Ariaseta tidak mengirim header fallback; model yang menjawab dilaporkan di body (`model`). */
export function servedModel(json: unknown, requestedModel: string): string {
  const model = typeof json === "object" && json !== null ? (json as { model?: unknown }).model : undefined;
  return typeof model === "string" && model.trim() ? model.trim() : requestedModel;
}

export function ariasetaErrorForStatus(status: number): ExplainErrorCode {
  if (status === 401 || status === 403) return "ai_auth";
  if (status === 429) return "ai_rate_limited";
  if (status === 408 || status >= 500) return "ai_unavailable";
  return "ai_bad_request";
}

type GenerateOptions = {
  apiKey: string;
  model: string;
  request: StructuredJsonRequest;
  image?: ImageInput;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  url?: string;
};

export async function generateAriasetaJson({
  apiKey,
  model,
  request,
  image,
  fetchImpl = fetch,
  timeoutMs = ARIASETA_TIMEOUT_MS,
  url = ARIASETA_CHAT_COMPLETIONS_URL,
}: GenerateOptions): Promise<AriasetaResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildAriasetaChatBody(model, request, image)),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      // Hanya status yang dicatat; pesan error upstream bisa memuat detail konfigurasi.
      console.warn(`[ariaseta] HTTP ${response.status}`);
      return { ok: false, error: ariasetaErrorForStatus(response.status) };
    }
    const json: unknown = await response.json();
    const result = extractAriasetaText(json);
    if (!result.ok) {
      console.warn(`[ariaseta] respons tidak dapat dipakai (${result.error})`);
      return result;
    }
    return { ...result, servedBy: servedModel(json, model) };
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: "ai_timeout" };
    if (error instanceof SyntaxError) return { ok: false, error: "ai_failed" };
    console.warn(`[ariaseta] gagal terhubung: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, error: "ai_network" };
  } finally {
    clearTimeout(timer);
  }
}
