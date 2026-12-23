// Test pemilihan provider dari environment. Tidak memanggil jaringan.
// Keputusan provider: Ariaseta lewat LiteLLM adalah satu-satunya jalur; tidak ada jalur ke provider lain.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getAIProvider } from "@/lib/ai-provider";

const warnings: string[] = [];
console.warn = (...args: unknown[]) => warnings.push(args.map(String).join(" "));

test("litellm needs base URL and key; model defaults to deepseek-v4-flash", () => {
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_API_KEY: "k" }).ok, false);
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "http://localhost:4000/v1" }).ok, false);
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "not a url", LITELLM_API_KEY: "k" }).ok, false);
  const r = getAIProvider({ AI_PROVIDER: " LiteLLM ", LITELLM_BASE_URL: "http://localhost:4000/v1", LITELLM_API_KEY: "k" });
  assert.ok(r.ok);
  assert.equal(r.provider.name, "litellm");
  assert.equal(r.provider.model, "deepseek-v4-flash");
});

test("LITELLM_MODEL from the environment still wins over the default", () => {
  const custom = getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "http://h/v1", LITELLM_API_KEY: "k", LITELLM_MODEL: "foodloop-ariaseta" });
  assert.ok(custom.ok);
  assert.equal(custom.provider.model, "foodloop-ariaseta");
  const blank = getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "http://h/v1", LITELLM_API_KEY: "k", LITELLM_MODEL: "   " });
  assert.ok(blank.ok);
  assert.equal(blank.provider.model, "deepseek-v4-flash");
});

test("the default model is never the LiteLLM-only alias foodloop-primary", () => {
  const r = getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "https://router.ariaseta.com/v1", LITELLM_API_KEY: "k" });
  assert.ok(r.ok);
  assert.notEqual(r.provider.model, "foodloop-primary");
  assert.equal(r.provider.model, "deepseek-v4-flash");
});

test("unset provider falls back to litellm, not to a paid third-party provider", () => {
  // Konfigurasi lama tanpa AI_PROVIDER harus tetap memakai gateway LiteLLM (Ariaseta).
  const r = getAIProvider({ LITELLM_BASE_URL: "http://localhost:4000/v1", LITELLM_API_KEY: "k" });
  assert.ok(r.ok);
  assert.equal(r.provider.name, "litellm");
});

test("gemini is no longer a selectable provider, even with a valid GEMINI_API_KEY", () => {
  for (const value of ["gemini", "openai", "groq", "openrouter"]) {
    assert.deepEqual(
      getAIProvider({ AI_PROVIDER: value, GEMINI_API_KEY: "k", OPENAI_API_KEY: "k" }),
      { ok: false, error: "not_configured" },
      value,
    );
  }
});

test("unsupported provider is rejected loudly, never silently redirected", () => {
  warnings.length = 0;
  getAIProvider({ AI_PROVIDER: "openai", OPENAI_API_KEY: "k" });
  assert.ok(warnings.some((w) => w.includes("tidak didukung")));
});
