// Klien Gemini Interactions API. Hanya dipakai di server.
// Satu-satunya file yang tahu URL, header, format body, dan format respons Gemini.
// Referensi (diverifikasi 2026-12-09): https://aistudio.google.com/api-reference/interactions-api/create-interaction
import type { ExplainErrorCode, StructuredJsonRequest } from "@/lib/surplus-explainer";

export const GEMINI_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_TOKENS = 2048;

export type GenerateResult = { ok: true; text: string } | { ok: false; error: ExplainErrorCode };

/** Body Interactions API. `store: false`: interaksi tidak disimpan untuk dilanjutkan nanti. */
export function buildInteractionBody(model: string, request: StructuredJsonRequest) {
  return {
    model,
    system_instruction: request.systemInstruction,
    input: request.input,
    response_format: { type: "text", mime_type: "application/json", schema: request.schema },
    generation_config: { max_output_tokens: MAX_OUTPUT_TOKENS },
    store: false,
  };
}

/** Teks jawaban ada di steps[].content[].text pada step bertipe "model_output". */
export function extractInteractionText(json: unknown): GenerateResult {
  if (typeof json !== "object" || json === null) return { ok: false, error: "ai_failed" };
  const { status, steps } = json as { status?: unknown; steps?: unknown };
  if (status === "incomplete") return { ok: false, error: "ai_incomplete" };
  if (status !== "completed" || !Array.isArray(steps)) return { ok: false, error: "ai_failed" };
  const text = steps
    .filter((s): s is { type: string; content: unknown[] } => s?.type === "model_output" && Array.isArray(s.content))
    .flatMap((s) => s.content)
    .filter(
      (c): c is { type: string; text: string } =>
        (c as { type?: unknown })?.type === "text" && typeof (c as { text?: unknown }).text === "string",
    )
    .map((c) => c.text)
    .join("")
    .trim();
  return text ? { ok: true, text } : { ok: false, error: "ai_failed" };
}

function errorForStatus(status: number): ExplainErrorCode {
  if (status === 401 || status === 403) return "ai_auth";
  if (status === 429) return "ai_rate_limited";
  if (status >= 500) return "ai_unavailable";
  return "ai_bad_request";
}

/** Kode error dari body Google ({"error":{"code":"..."}}), untuk log server. Tidak pernah memuat API key. */
async function upstreamErrorCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } };
    return typeof body.error?.code === "string" ? body.error.code : "unknown";
  } catch {
    return "unreadable";
  }
}

type GenerateOptions = {
  apiKey: string;
  request: StructuredJsonRequest;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/** Mengirim permintaan JSON terstruktur ke Gemini dan mengembalikan teks jawaban atau kode error. */
export async function generateStructuredJson({
  apiKey,
  request,
  model = GEMINI_MODEL,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: GenerateOptions): Promise<GenerateResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  try {
    const response = await fetchImpl(GEMINI_INTERACTIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(buildInteractionBody(model, request)),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      console.warn(`[gemini] HTTP ${response.status} (${await upstreamErrorCode(response)})`);
      return { ok: false, error: errorForStatus(response.status) };
    }
    const result = extractInteractionText(await response.json());
    if (!result.ok) console.warn(`[gemini] respons tidak dapat dipakai (${result.error})`);
    return result;
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: "ai_timeout" };
    if (error instanceof SyntaxError) return { ok: false, error: "ai_failed" };
    console.warn(`[gemini] gagal terhubung: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, error: "ai_network" };
  } finally {
    clearTimeout(timer);
  }
}
