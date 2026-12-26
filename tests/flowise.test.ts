// Test konektor Flowise dan route /api/knowledge/ask dengan fetch palsu (tanpa jaringan).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { askFlowise, buildFlowiseQuestion, getFlowiseConfig, parseChatId, parsePrediction, parseQuestion, predictionUrl } from "@/lib/flowise";
import { POST } from "@/app/api/knowledge/ask/route";

const ID = "00000000-0000-4000-8000-000000000001";
const realFetch = globalThis.fetch;
console.warn = () => {};
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of [
    "FLOWISE_API_URL", "FLOWISE_CHATFLOW_ID", "FLOWISE_API_KEY",
    "GEMINI_API_KEY", "QDRANT_URL", "QDRANT_API_KEY",
    "LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_MODEL",
  ]) delete process.env[k];
});

type Call = { url: string; init: RequestInit };
function fake(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

test("config: origin or /api/v1 URL, UUID chatflow id, optional key", () => {
  assert.equal(getFlowiseConfig({}), null);
  assert.equal(getFlowiseConfig({ FLOWISE_API_URL: "http://localhost:3001", FLOWISE_CHATFLOW_ID: "../../x" }), null);
  assert.equal(getFlowiseConfig({ FLOWISE_API_URL: "ftp://h", FLOWISE_CHATFLOW_ID: ID }), null);
  const a = getFlowiseConfig({ FLOWISE_API_URL: "http://localhost:3001/api/v1/", FLOWISE_CHATFLOW_ID: ID });
  assert.deepEqual(a, { baseUrl: "http://localhost:3001", chatflowId: ID, apiKey: undefined });
  assert.equal(predictionUrl(a!), `http://localhost:3001/api/v1/prediction/${ID}`);
});

test("question: trimmed, whitespace collapsed, length limits", () => {
  assert.deepEqual(parseQuestion({ question: "  apa   itu FoodLoop? " }), { ok: true, question: "apa itu FoodLoop?" });
  for (const q of ["", "  a ", "x".repeat(1001), 5, undefined]) assert.equal(parseQuestion({ question: q }).ok, false);
  assert.equal(parseQuestion(null).ok, false);
});

test("prediction: sources parsed, deduplicated; no sources means not document-grounded", () => {
  const doc = { pageContent: " Tujuan   FoodLoop adalah… ", metadata: { source: "C:\\files\\KB.pdf", loc: { pageNumber: 2 } } };
  const r = parsePrediction({ text: " Jawaban ", sourceDocuments: [doc, doc, { pageContent: "" }, null] });
  assert.deepEqual(r, { ok: true, value: { answer: "Jawaban", sources: [{ title: "KB.pdf", page: 2, excerpt: "Tujuan FoodLoop adalah…" }] } });
  assert.deepEqual(parsePrediction({ text: "x" }), { ok: true, value: { answer: "x", sources: [] } });
  assert.equal(parsePrediction({ text: "" }).ok, false);
  assert.equal(parsePrediction("x").ok, false);
});

test("ask: key only in Authorization header, status mapping, network, timeout", async () => {
  const config = { baseUrl: "http://f", chatflowId: ID, apiKey: "flow-secret" };
  const calls: Call[] = [];
  const ok = await askFlowise({ config, question: "q?", chatId: "11111111-1111-4111-8111-111111111111", fetchImpl: fake(200, { text: "a" }, calls) });
  assert.equal(ok.ok, true);
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer flow-secret");
  assert.ok(!calls[0].url.includes("flow-secret") && !String(calls[0].init.body).includes("flow-secret"));
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), { question: "q?", chatId: "11111111-1111-4111-8111-111111111111", streaming: false });
  for (const [s, e] of [[401, "knowledge_auth"], [404, "knowledge_not_found"], [500, "knowledge_unavailable"]] as const)
    assert.deepEqual(await askFlowise({ config, question: "q?", chatId: "11111111-1111-4111-8111-111111111111", fetchImpl: fake(s, { message: "Qdrant error at https://x" }) }), { ok: false, error: e });
  const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  assert.deepEqual(await askFlowise({ config, question: "q?", chatId: "11111111-1111-4111-8111-111111111111", fetchImpl: down }), { ok: false, error: "knowledge_network" });
  const hang = ((_u: string, init: RequestInit) => new Promise((_, rej) => init.signal?.addEventListener("abort", () => rej(init.signal?.reason)))) as unknown as typeof fetch;
  assert.deepEqual(await askFlowise({ config, question: "q?", chatId: "11111111-1111-4111-8111-111111111111", fetchImpl: hang, timeoutMs: 10 }), { ok: false, error: "knowledge_timeout" });
});

const SESSION = "22222222-2222-4222-8222-222222222222";

const items = [
  { id: "a", name: "Nasi", category: "makanan-siap", quantity: 5, unit: "porsi", availableUntil: "2026-12-12", createdAt: "2026-12-01T00:00:00.000Z" },
  { id: "b", name: "Apel", category: "sayur-buah", quantity: 2, unit: "kg", createdAt: "2026-12-01T00:00:00.000Z" },
];

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/knowledge/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));

test("route: invalid question 400, not configured 503, upstream details never leak", async () => {
  assert.equal((await post({ question: "a" })).status, 400);
  assert.equal((await post("{bad")).status, 400);
  // With no RAG config vars set, route returns 503 not_configured
  const nc = await post({ question: "Apa itu FoodLoop?" });
  assert.equal(nc.status, 503);
  const ncJson = await nc.json() as { error: string; message: string };
  assert.equal(ncJson.error, "not_configured");
  // Error message must not leak upstream URLs or secrets
  assert.ok(!/qdrant\.io|cluster|api-key/i.test(ncJson.message), ncJson.message);
});

test("route: success returns answer, sources and a new chatId; no app data when none sent", async () => {
  // Set RAG env vars; mock all three upstream services
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.QDRANT_URL = "https://qdrant.example.com";
  process.env.QDRANT_API_KEY = "test-qdrant";
  process.env.LITELLM_BASE_URL = "https://llm.example.com/v1";
  process.env.LITELLM_API_KEY = "test-llm";
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("generativelanguage"))
      return new Response(JSON.stringify({ embedding: { values: Array<number>(3072).fill(0.1) } }), { status: 200 });
    if (u.includes("qdrant.example.com"))
      return new Response(JSON.stringify({ result: [{ id: "x", score: 0.9, payload: { content: "isi dokumen", metadata: { source_title: "KB.pdf", loc: { pageNumber: 1 } } } }] }), { status: 200 });
    // LLM
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "Jawaban RAG." } }] }), { status: 200 });
  }) as unknown as typeof fetch;

  const data = await (await post({ question: "Apa itu FoodLoop?" })).json();
  assert.equal(data.ok, true);
  assert.equal(data.answer, "Jawaban RAG.");
  assert.equal(data.sources.length, 1);
  assert.equal(data.sources[0].title, "KB.pdf");
  assert.equal(data.appData, null);
  assert.match(data.chatId, /^[0-9a-f-]{36}$/);
});

test("route: an existing chatId is reused so Flowise keeps the conversation", async () => {
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.QDRANT_URL = "https://qdrant.example.com";
  process.env.QDRANT_API_KEY = "test-qdrant";
  process.env.LITELLM_BASE_URL = "https://llm.example.com/v1";
  process.env.LITELLM_API_KEY = "test-llm";
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("generativelanguage"))
      return new Response(JSON.stringify({ embedding: { values: Array<number>(3072).fill(0.1) } }), { status: 200 });
    if (u.includes("qdrant.example.com"))
      return new Response(JSON.stringify({ result: [] }), { status: 200 });
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "Lanjutan." } }] }), { status: 200 });
  }) as unknown as typeof fetch;

  const data = await (await post({ question: "Lalu bagaimana?", chatId: SESSION })).json();
  assert.equal(data.chatId, SESSION);
  assert.equal((await post({ question: "Lalu bagaimana?", chatId: "not-a-uuid" })).status, 400);
});

test("route: inventory context is computed by the server and sent as verified facts", async () => {
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.QDRANT_URL = "https://qdrant.example.com";
  process.env.QDRANT_API_KEY = "test-qdrant";
  process.env.LITELLM_BASE_URL = "https://llm.example.com/v1";
  process.env.LITELLM_API_KEY = "test-llm";
  const llmBodies: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("generativelanguage"))
      return new Response(JSON.stringify({ embedding: { values: Array<number>(3072).fill(0.1) } }), { status: 200 });
    if (u.includes("qdrant.example.com"))
      return new Response(JSON.stringify({ result: [] }), { status: 200 });
    // LLM — capture request body
    llmBodies.push(typeof init?.body === "string" ? init.body : "");
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "Jawaban." } }] }), { status: 200 });
  }) as unknown as typeof fetch;

  const data = await (await post({ question: "Apa yang harus saya lakukan?", inventory: { items, today: "2026-12-12" } })).json();
  assert.deepEqual(data.appData, {
    today: "2026-12-12", totalItems: 2, expiringSoon: 1, expired: 0, withoutDate: 1,
    quantityByUnit: [{ unit: "kg", quantity: 2 }, { unit: "porsi", quantity: 5 }],
  });
  // Facts must appear in the LLM user message
  const sentUser = JSON.parse(llmBodies[0]).messages.find((m: { role: string }) => m.role === "user").content as string;
  assert.match(sentUser, /jumlah_item/);
  assert.match(sentUser, /Apa yang harus saya lakukan/);
});

test("route: invalid inventory context is rejected before RAG; empty inventory sends no context", async () => {
  process.env.GEMINI_API_KEY = "test-gemini";
  process.env.QDRANT_URL = "https://qdrant.example.com";
  process.env.QDRANT_API_KEY = "test-qdrant";
  process.env.LITELLM_BASE_URL = "https://llm.example.com/v1";
  process.env.LITELLM_API_KEY = "test-llm";
  let upstreamCalled = false;
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (u.includes("generativelanguage"))
      return new Response(JSON.stringify({ embedding: { values: Array<number>(3072).fill(0.1) } }), { status: 200 });
    if (u.includes("qdrant.example.com"))
      return new Response(JSON.stringify({ result: [] }), { status: 200 });
    upstreamCalled = true;
    return new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: "ok" } }] }), { status: 200 });
  }) as unknown as typeof fetch;

  const bad = await post({ question: "Apa?", inventory: { items: [{ ...items[0], quantity: -1 }], today: "2026-12-12" } });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, "invalid_context");

  const empty = await (await post({ question: "Apa itu FoodLoop?", inventory: { items: [], today: "2026-12-12" } })).json();
  assert.equal(empty.appData, null);
  assert.equal(empty.ok, true);
});

test("source title prefers source_title and ignores the PDF loader's 'blob' placeholder", () => {
  const r = parsePrediction({
    text: "Jawaban",
    sourceDocuments: [
      { pageContent: "a", metadata: { source: "blob", source_title: "FoodLoop AI Knowledge Base v1.0", loc: { pageNumber: 3 } } },
      { pageContent: "b", metadata: { source: "blob" } },
    ],
  });
  assert.ok(r.ok);
  assert.deepEqual(r.value.sources.map((s) => [s.title, s.page]), [["FoodLoop AI Knowledge Base v1.0", 3], ["Dokumen tanpa nama", null]]);
});
