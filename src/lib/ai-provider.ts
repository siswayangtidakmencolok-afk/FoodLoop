// Lapisan provider AI. Satu-satunya tempat yang membaca konfigurasi provider dari environment server.
// Logika fitur (route, explainer) hanya bergantung pada antarmuka `AIProvider`, bukan pada SDK/format provider.
import type { ExplainErrorCode, StructuredJsonRequest } from "@/lib/surplus-explainer";
import { GEMINI_MODEL, generateStructuredJson as generateWithGemini } from "@/lib/gemini";
import { DEFAULT_LITELLM_MODEL, generateStructuredJson as generateWithLiteLLM } from "@/lib/litellm";

/** `servedBy`: model yang benar-benar menjawab, bila provider melaporkannya (mis. setelah fallback). */
export type GenerateResult = { ok: true; text: string; servedBy?: string } | { ok: false; error: ExplainErrorCode };

export type AIProvider = {
  /** Nama provider yang dikonfigurasi, untuk log. */
  name: "gemini" | "litellm";
  /** Model yang diminta. */
  model: string;
  generate(request: StructuredJsonRequest): Promise<GenerateResult>;
};

type Env = Record<string, string | undefined>;

export type ProviderResult = { ok: true; provider: AIProvider } | { ok: false; error: "not_configured" };

/**
 * Memilih provider dari `AI_PROVIDER`:
 * - kosong / "gemini": Gemini langsung, butuh `GEMINI_API_KEY`.
 * - "litellm": proxy LiteLLM, butuh `LITELLM_BASE_URL` dan `LITELLM_API_KEY`; `LITELLM_MODEL` opsional.
 * Nilai lain dianggap konfigurasi salah (tidak diam-diam jatuh ke provider lain).
 */
export function getAIProvider(env: Env = process.env): ProviderResult {
  const choice = (env.AI_PROVIDER ?? "").trim().toLowerCase() || "gemini";

  if (choice === "gemini") {
    const apiKey = env.GEMINI_API_KEY?.trim();
    if (!apiKey) return { ok: false, error: "not_configured" };
    return {
      ok: true,
      provider: { name: "gemini", model: GEMINI_MODEL, generate: (request) => generateWithGemini({ apiKey, request }) },
    };
  }

  if (choice === "litellm") {
    const baseUrl = env.LITELLM_BASE_URL?.trim();
    const apiKey = env.LITELLM_API_KEY?.trim();
    const model = env.LITELLM_MODEL?.trim() || DEFAULT_LITELLM_MODEL;
    if (!baseUrl || !apiKey || !isHttpUrl(baseUrl)) return { ok: false, error: "not_configured" };
    return {
      ok: true,
      provider: { name: "litellm", model, generate: (request) => generateWithLiteLLM({ baseUrl, apiKey, model, request }) },
    };
  }

  console.warn(`[ai] AI_PROVIDER tidak dikenal: "${choice}"`);
  return { ok: false, error: "not_configured" };
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}
