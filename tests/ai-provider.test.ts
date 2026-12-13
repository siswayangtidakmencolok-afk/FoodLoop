// Test pemilihan provider dari environment. Tidak memanggil jaringan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { getAIProvider } from "@/lib/ai-provider";

console.warn = () => {};

test("default is Gemini and needs GEMINI_API_KEY", () => {
  assert.deepEqual(getAIProvider({}), { ok: false, error: "not_configured" });
  const r = getAIProvider({ GEMINI_API_KEY: "k" });
  assert.ok(r.ok);
  assert.equal(r.provider.name, "gemini");
});

test("litellm needs base URL and key; model defaults to foodloop-primary", () => {
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_API_KEY: "k" }).ok, false);
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "http://localhost:4000/v1" }).ok, false);
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "not a url", LITELLM_API_KEY: "k" }).ok, false);
  const r = getAIProvider({ AI_PROVIDER: " LiteLLM ", LITELLM_BASE_URL: "http://localhost:4000/v1", LITELLM_API_KEY: "k" });
  assert.ok(r.ok);
  assert.equal(r.provider.name, "litellm");
  assert.equal(r.provider.model, "foodloop-primary");
  const custom = getAIProvider({ AI_PROVIDER: "litellm", LITELLM_BASE_URL: "http://h/v1", LITELLM_API_KEY: "k", LITELLM_MODEL: "foodloop-ariaseta" });
  assert.ok(custom.ok);
  assert.equal(custom.provider.model, "foodloop-ariaseta");
});

test("litellm selection does not silently use Gemini even if GEMINI_API_KEY exists", () => {
  assert.equal(getAIProvider({ AI_PROVIDER: "litellm", GEMINI_API_KEY: "k" }).ok, false);
});

test("unknown provider is a configuration error, not a silent fallback", () => {
  assert.deepEqual(getAIProvider({ AI_PROVIDER: "openai", GEMINI_API_KEY: "k" }), { ok: false, error: "not_configured" });
});
