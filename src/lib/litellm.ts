// Klien LiteLLM Proxy (API OpenAI-compatible: POST {base}/chat/completions). Hanya dipakai di server.
// LiteLLM yang mengurus routing model dan fallback antar provider; klien ini hanya memanggil satu alias model
// dan melaporkan model mana yang benar-benar menjawab (header x-litellm-*), agar fallback tidak disamarkan.
import type { GenerateResult } from "@/lib/ai-provider";
import type { ExplainErrorCode, StructuredJsonRequest } from "@/lib/surplus-explainer";

// `foodloop-primary` hanya alias di konfigurasi LiteLLM proxy; Ariaseta menolaknya dengan HTTP 404
// (`model 'foodloop-primary' not found`). Default harus nama model yang dikenal Ariaseta langsung.
export const DEFAULT_LITELLM_MODEL = "deepseek-v4-flash";
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_OUTPUT_TOKENS = 2048;

/**
 * `deepseek-v4-flash` adalah model reasoning. Dengan effort default ia memakai ~1.800-3.300 token untuk
 * reasoning di dalam `max_tokens`, sehingga `finish_reason` menjadi `length` dan JSON terpotong.
 * "none" mematikan reasoning (terukur: reasoning_tokens=0, finish_reason=stop); "low" masih terpotong.
 */
const REASONING_EFFORT = "none";

export function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`;
}

/** Gambar untuk model vision, dikirim sebagai data URL (format `image_url` OpenAI-compatible). */
export type ImageInput = { mimeType: string; base64: string };

export function buildChatBody(model: string, request: StructuredJsonRequest, image?: ImageInput) {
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
export function extractChatText(json: unknown): { ok: true; text: string } | { ok: false; error: ExplainErrorCode } {
  if (typeof json !== "object" || json === null) return { ok: false, error: "ai_failed" };
  const choice = (json as { choices?: unknown }).choices;
  const first = Array.isArray(choice) ? (choice[0] as { finish_reason?: unknown; message?: { content?: unknown } }) : undefined;
  if (!first) return { ok: false, error: "ai_failed" };
  if (first.finish_reason === "length") return { ok: false, error: "ai_incomplete" };
  const text = typeof first.message?.content === "string" ? first.message.content.trim() : "";
  return text ? { ok: true, text } : { ok: false, error: "ai_failed" };
}

/**
 * Model yang menjawab menurut LiteLLM. `x-litellm-model-group` adalah alias yang melayani;
 * bila `x-litellm-attempted-fallbacks` > 0, alias itu adalah cadangan, bukan model yang diminta.
 */
export function servedByFromHeaders(headers: Headers, requestedModel: string): string {
  const group = headers.get("x-litellm-model-group")?.trim() || requestedModel;
  const fallbacks = Number(headers.get("x-litellm-attempted-fallbacks") ?? 0);
  return fallbacks > 0 || group !== requestedModel ? `${group} (cadangan untuk ${requestedModel})` : group;
}

function errorForStatus(status: number): ExplainErrorCode {
  if (status === 401 || status === 403) return "ai_auth";
  if (status === 429) return "ai_rate_limited";
  if (status === 408 || status >= 500) return "ai_unavailable";
  return "ai_bad_request";
}

type GenerateOptions = {
  baseUrl: string;
  apiKey: string;
  model: string;
  request: StructuredJsonRequest;
  image?: ImageInput;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export async function generateStructuredJson({
  baseUrl,
  apiKey,
  model,
  request,
  image,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: GenerateOptions): Promise<GenerateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  try {
    const response = await fetchImpl(chatCompletionsUrl(baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildChatBody(model, request, image)),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      // Hanya status yang dicatat; pesan error upstream bisa memuat detail konfigurasi.
      console.warn(`[litellm] HTTP ${response.status}`);
      return { ok: false, error: errorForStatus(response.status) };
    }
    const result = extractChatText(await response.json());
    if (!result.ok) {
      console.warn(`[litellm] respons tidak dapat dipakai (${result.error})`);
      return result;
    }
    return { ...result, servedBy: servedByFromHeaders(response.headers, model) };
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: "ai_timeout" };
    if (error instanceof SyntaxError) return { ok: false, error: "ai_failed" };
    console.warn(`[litellm] gagal terhubung: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, error: "ai_network" };
  } finally {
    clearTimeout(timer);
  }
}
