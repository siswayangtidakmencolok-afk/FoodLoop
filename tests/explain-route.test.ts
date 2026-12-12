// Test route POST /api/assistant/explain dengan `fetch` palsu (tanpa jaringan dan tanpa API key asli).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "@/app/api/assistant/explain/route";

const realFetch = globalThis.fetch;
let geminiCalls = 0;

function mockGemini(status: number, body: unknown) {
  globalThis.fetch = (async () => {
    geminiCalls += 1;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
}

function aiAnswer(answer: unknown) {
  return { status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(answer) }] }] };
}

function post(body: unknown) {
  return POST(
    new Request("http://localhost/api/assistant/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

const items = [
  { id: "a", name: "Nasi", category: "makanan-siap", quantity: 2, unit: "porsi", availableUntil: "2026-12-10", createdAt: "2026-12-01T00:00:00.000Z" },
];
const validBody = { items, today: "2026-12-10" };

console.warn = () => {};

afterEach(() => {
  globalThis.fetch = realFetch;
  geminiCalls = 0;
  for (const name of ["GEMINI_API_KEY", "AI_PROVIDER", "LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_MODEL"]) delete process.env[name];
});

test("empty inventory: 400 and Gemini is never called", async () => {
  process.env.GEMINI_API_KEY = "test-key";
  mockGemini(200, {});
  const response = await post({ items: [], today: "2026-12-10" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "empty_inventory");
  assert.equal(geminiCalls, 0);
});

test("invalid JSON and invalid items: 400 without calling Gemini", async () => {
  process.env.GEMINI_API_KEY = "test-key";
  mockGemini(200, {});
  assert.equal((await post("{not json")).status, 400);
  assert.equal((await post({ items: [{ ...items[0], quantity: 0 }], today: "2026-12-10" })).status, 400);
  assert.equal(geminiCalls, 0);
});

test("missing GEMINI_API_KEY: 503 not_configured without calling Gemini", async () => {
  mockGemini(200, {});
  const response = await post(validBody);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "not_configured");
  assert.equal(geminiCalls, 0);
});

test("success: returns validated explanation plus the code-computed facts", async () => {
  process.env.GEMINI_API_KEY = "test-key";
  const answer = {
    summary: "Ada 1 item yang perlu dipakai hari ini.",
    observations: ["Nasi 2 porsi tersedia sampai 10 Desember 2026."],
    risks: ["Nasi bisa terbuang bila tidak dipakai hari ini."],
    suggestions: ["Habiskan nasi hari ini atau bagikan."],
    limitations: ["Hanya berdasarkan data yang dicatat."],
  };
  mockGemini(200, aiAnswer(answer));
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.explanation, answer);
  assert.equal(data.facts.totalItems, 1);
  assert.equal(data.facts.expiringSoon[0].daysLeft, 0);
  assert.equal(geminiCalls, 1);
});

test("AI invents a number: 502 ai_ungrounded and nothing is shown", async () => {
  process.env.GEMINI_API_KEY = "test-key";
  mockGemini(200, aiAnswer({ summary: "Ada 15 porsi nasi.", observations: [], risks: [], suggestions: [], limitations: [] }));
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_ungrounded");
  assert.equal(data.explanation, undefined);
});

test("Gemini rejects the key: 502 ai_auth with a readable message", async () => {
  process.env.GEMINI_API_KEY = "wrong-key";
  mockGemini(401, { error: { code: "authentication", message: "bad key" } });
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_auth");
  assert.ok(!JSON.stringify(data).includes("wrong-key"));
});

function useLiteLLM() {
  process.env.AI_PROVIDER = "litellm";
  process.env.LITELLM_BASE_URL = "http://localhost:4000/v1";
  process.env.LITELLM_API_KEY = "litellm-test-key";
}

function mockLiteLLM(answer: unknown, headers: Record<string, string>) {
  globalThis.fetch = (async () => {
    geminiCalls += 1;
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(answer) } }] }), { status: 200, headers });
  }) as typeof fetch;
}

const groundedAnswer = {
  summary: "Ada 1 item yang perlu dipakai hari ini.",
  observations: ["Nasi 2 porsi tersedia sampai 10 Desember 2026."],
  risks: ["Nasi bisa terbuang bila tidak dipakai hari ini."],
  suggestions: ["Habiskan nasi hari ini atau bagikan."],
  limitations: ["Hanya berdasarkan data yang dicatat."],
};

test("litellm: primary answer is reported as the primary alias", async () => {
  useLiteLLM();
  mockLiteLLM(groundedAnswer, { "x-litellm-model-group": "foodloop-primary", "x-litellm-attempted-fallbacks": "0" });
  const data = await (await post(validBody)).json();
  assert.equal(data.ok, true);
  assert.equal(data.model, "foodloop-primary");
});

test("litellm: fallback answer is labelled as fallback, never as the primary", async () => {
  useLiteLLM();
  mockLiteLLM(groundedAnswer, { "x-litellm-model-group": "foodloop-ariaseta", "x-litellm-attempted-fallbacks": "1" });
  const data = await (await post(validBody)).json();
  assert.equal(data.ok, true);
  assert.equal(data.model, "foodloop-ariaseta (cadangan untuk foodloop-primary)");
});

test("litellm: missing LiteLLM config is 503 even when GEMINI_API_KEY exists", async () => {
  process.env.AI_PROVIDER = "litellm";
  process.env.GEMINI_API_KEY = "test-key";
  mockGemini(200, {});
  const response = await post(validBody);
  assert.equal(response.status, 503);
  assert.equal(geminiCalls, 0);
});
