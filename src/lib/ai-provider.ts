// Lapisan provider AI. Satu-satunya tempat yang membaca konfigurasi provider dari environment server.
// Logika fitur (route, explainer) hanya bergantung pada antarmuka `AIProvider`, bukan pada SDK/format provider.
//
// Keputusan produk: Ariaseta (DeepSeek pada paket aktif) adalah satu-satunya provider AI.
// Tidak ada jalur ke Gemini/OpenAI/penyedia berbayar lain di sini, sehingga permintaan tidak pernah
// diam-diam berpindah provider: bila Ariaseta tidak terjangkau, permintaan gagal dengan kode error jelas.
import type { ExplainErrorCode, StructuredJsonRequest } from "@/lib/surplus-explainer";
import { DEFAULT_LITELLM_MODEL, generateStructuredJson as generateWithLiteLLM } from "@/lib/litellm";

/** `servedBy`: model yang benar-benar menjawab, bila provider melaporkannya (mis. setelah fallback). */
export type GenerateResult = { ok: true; text: string; servedBy?: string } | { ok: false; error: ExplainErrorCode };

export type AIProvider = {
  /** Nama provider yang dikonfigurasi, untuk log. */
  name: "litellm";
  /** Model yang diminta. */
  model: string;
  generate(request: StructuredJsonRequest): Promise<GenerateResult>;
};

type Env = Record<string, string | undefined>;

export type ProviderResult = { ok: true; provider: AIProvider } | { ok: false; error: "not_configured" };

/**
 * Memilih provider dari `AI_PROVIDER`. Hanya "litellm" (gateway ke Ariaseta) yang didukung.
 * Kosong dianggap "litellm" agar konfigurasi lama tidak berubah perilaku tanpa sengaja.
 * Nilai lain diperlakukan sebagai salah konfigurasi dan ditolak keras, bukan dialihkan ke provider lain.
 */
export function getAIProvider(env: Env = process.env): ProviderResult {
  const choice = (env.AI_PROVIDER ?? "").trim().toLowerCase() || "litellm";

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

  console.warn(`[ai] AI_PROVIDER tidak didukung: "${choice}" (hanya "litellm" / Ariaseta)`);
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
