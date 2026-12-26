// Test route POST /api/assistant/explain dengan `fetch` palsu (tanpa jaringan dan tanpa API key asli).
// Provider yang diuji hanya jalur Ariaseta lewat LiteLLM; tidak ada lagi jalur langsung ke Gemini.
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "@/app/api/assistant/explain/route";

const realFetch = globalThis.fetch;
let upstreamCalls = 0;
const sentBodies: string[] = [];

function mockJson(status: number, body: unknown, headers: Record<string, string> = {}) {
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    upstreamCalls += 1;
    sentBodies.push(String(init.body));
    return new Response(JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
}

function mockThrow() {
  globalThis.fetch = (async () => {
    upstreamCalls += 1;
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
}

function choice(content: string, finishReason = "stop") {
  return { choices: [{ finish_reason: finishReason, message: { content } }] };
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

const groundedAnswer = {
  summary: "Ada 1 item yang perlu dipakai hari ini.",
  observations: ["Nasi 2 porsi tersedia sampai 10 Desember 2026."],
  risks: ["Nasi bisa terbuang bila tidak dipakai hari ini."],
  suggestions: ["Habiskan nasi hari ini atau bagikan."],
  limitations: ["Hanya berdasarkan data yang dicatat."],
};

console.warn = () => {};

afterEach(() => {
  globalThis.fetch = realFetch;
  upstreamCalls = 0;
  sentBodies.length = 0;
  for (const name of ["GEMINI_API_KEY", "AI_PROVIDER", "LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_MODEL"]) delete process.env[name];
});

function useLiteLLM() {
  process.env.AI_PROVIDER = "litellm";
  process.env.LITELLM_BASE_URL = "http://localhost:4000/v1";
  process.env.LITELLM_API_KEY = "litellm-test-key";
}

test("empty inventory: 400 and the provider is never called", async () => {
  useLiteLLM();
  mockJson(200, {});
  const response = await post({ items: [], today: "2026-12-10" });
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "empty_inventory");
  assert.equal(upstreamCalls, 0);
});

test("invalid JSON and invalid items: 400 without calling the provider", async () => {
  useLiteLLM();
  mockJson(200, {});
  assert.equal((await post("{not json")).status, 400);
  assert.equal((await post({ items: [{ ...items[0], quantity: 0 }], today: "2026-12-10" })).status, 400);
  assert.equal(upstreamCalls, 0);
});

test("missing provider config: 503 not_configured without any upstream call", async () => {
  mockJson(200, {});
  const response = await post(validBody);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "not_configured");
  assert.equal(upstreamCalls, 0);
});

test("GEMINI_API_KEY alone no longer configures a provider: 503, no upstream call", async () => {
  process.env.GEMINI_API_KEY = "test-key";
  mockJson(200, {});
  const response = await post(validBody);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "not_configured");
  assert.equal(upstreamCalls, 0);
});

test("success: validated explanation plus the code-computed facts", async () => {
  useLiteLLM();
  mockJson(200, choice(JSON.stringify(groundedAnswer)), { "x-litellm-model-group": "deepseek-v4-flash" });
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(data.explanation, groundedAnswer);
  assert.equal(data.facts.totalItems, 1);
  assert.equal(data.facts.expiringSoon[0].daysLeft, 0);
  assert.equal(data.model, "deepseek-v4-flash");
  assert.equal(upstreamCalls, 1);
});

test("default model sent upstream is deepseek-v4-flash, never the proxy-only alias", async () => {
  useLiteLLM();
  mockJson(200, choice(JSON.stringify(groundedAnswer)));
  await post(validBody);
  assert.equal(JSON.parse(sentBodies[0]).model, "deepseek-v4-flash");
});

test("LITELLM_MODEL from the environment overrides the default model", async () => {
  useLiteLLM();
  process.env.LITELLM_MODEL = "foodloop-ariaseta";
  mockJson(200, choice(JSON.stringify(groundedAnswer)));
  await post(validBody);
  assert.equal(JSON.parse(sentBodies[0]).model, "foodloop-ariaseta");
});

test("request body disables reasoning so the JSON is never truncated", async () => {
  useLiteLLM();
  mockJson(200, choice(JSON.stringify(groundedAnswer)));
  await post(validBody);
  const body = JSON.parse(sentBodies[0]);
  assert.equal(body.reasoning_effort, "none");
  assert.ok(body.max_tokens > 0);
});

test("reasoning model truncated by max_tokens: 502 ai_incomplete, never partial JSON", async () => {
  useLiteLLM();
  mockJson(200, choice('{"summary":"Ada 1 item', "length"));
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_incomplete");
  assert.equal(data.explanation, undefined);
});

test("AI invents a number: 502 ai_ungrounded and nothing is shown", async () => {
  useLiteLLM();
  mockJson(200, choice(JSON.stringify({ summary: "Ada 15 porsi nasi.", observations: [], risks: [], suggestions: [], limitations: [] })));
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_ungrounded");
  assert.equal(data.explanation, undefined);
});

test("provider rejects the key: 502 ai_auth with a readable message and no secret", async () => {
  useLiteLLM();
  mockJson(401, { error: { message: "bad key" } });
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_auth");
  assert.ok(!JSON.stringify(data).includes("litellm-test-key"));
});

test("Ariaseta unreachable: 502 ai_network with a clear message, nothing invented", async () => {
  useLiteLLM();
  mockThrow();
  const response = await post(validBody);
  const data = await response.json();
  assert.equal(response.status, 502);
  assert.equal(data.error, "ai_network");
  assert.match(data.message, /tidak dapat menghubungi layanan AI/);
  assert.equal(data.explanation, undefined);
});

test("litellm: fallback answer is labelled as fallback, never as the primary", async () => {
  useLiteLLM();
  mockJson(200, choice(JSON.stringify(groundedAnswer)), { "x-litellm-model-group": "foodloop-ariaseta", "x-litellm-attempted-fallbacks": "1" });
  const data = await (await post(validBody)).json();
  assert.equal(data.ok, true);
  assert.equal(data.model, "foodloop-ariaseta (cadangan untuk deepseek-v4-flash)");
});

