// Test klien Ariaseta langsung: URL, model, header Authorization, payload gambar, JSON Schema, status, timeout.
// Tidak memanggil jaringan sungguhan; `fetch` diganti fungsi palsu.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ARIASETA_CHAT_COMPLETIONS_URL,
  ARIASETA_VISION_MODEL,
  buildAriasetaChatBody,
  extractAriasetaText,
  generateAriasetaJson,
  servedModel,
} from "@/lib/ariaseta";

const request = { systemInstruction: "aturan", input: "data", schema: { type: "object" } };
type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

const answer = (text: string, finish_reason = "stop", model = ARIASETA_VISION_MODEL) => ({
  model,
  choices: [{ finish_reason, message: { content: text } }],
});
const base = { apiKey: "ariaseta-secret", model: ARIASETA_VISION_MODEL, request };

console.warn = () => {};

test("endpoint and model are the verified Ariaseta values", () => {
  assert.equal(ARIASETA_CHAT_COMPLETIONS_URL, "https://router.ariaseta.com/v1/chat/completions");
  assert.equal(ARIASETA_VISION_MODEL, "deepseek-v4-flash");
});

test("body: model, system + user messages, json_schema, reasoning disabled", () => {
  const body = buildAriasetaChatBody(ARIASETA_VISION_MODEL, request);
  assert.equal(body.model, "deepseek-v4-flash");
  assert.deepEqual(body.messages, [{ role: "system", content: "aturan" }, { role: "user", content: "data" }]);
  assert.equal(body.response_format.type, "json_schema");
  assert.deepEqual(body.response_format.json_schema.schema, { type: "object" });
  assert.equal(body.reasoning_effort, "none");
});

test("body: image is sent as an image_url data URL and reasoning stays disabled", () => {
  const body = buildAriasetaChatBody(ARIASETA_VISION_MODEL, request, { mimeType: "image/jpeg", base64: "AAAA" });
  assert.deepEqual(body.messages[1].content, [
    { type: "text", text: "data" },
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAAA" } },
  ]);
  assert.equal(body.reasoning_effort, "none");
});

test("extract: content, truncated, empty, garbage", () => {
  assert.deepEqual(extractAriasetaText(answer(' {"a":1} ')), { ok: true, text: '{"a":1}' });
  assert.deepEqual(extractAriasetaText(answer("{}", "length")), { ok: false, error: "ai_incomplete" });
  assert.deepEqual(extractAriasetaText(answer("")), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractAriasetaText({ choices: [] }), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractAriasetaText("garbage"), { ok: false, error: "ai_failed" });
});

test("servedModel: reported model wins, otherwise the requested model", () => {
  assert.equal(servedModel({ model: "deepseek-v4-flash" }, "fallback"), "deepseek-v4-flash");
  assert.equal(servedModel({}, "deepseek-v4-flash"), "deepseek-v4-flash");
  assert.equal(servedModel(null, "deepseek-v4-flash"), "deepseek-v4-flash");
});

test("generate: posts to Ariaseta with bearer key only in the header", async () => {
  const calls: Call[] = [];
  const result = await generateAriasetaJson({ ...base, fetchImpl: fakeFetch(200, answer("{}"), calls) });
  assert.deepEqual(result, { ok: true, text: "{}", servedBy: "deepseek-v4-flash" });
  assert.equal(calls[0].url, "https://router.ariaseta.com/v1/chat/completions");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer ariaseta-secret");
  assert.ok(!calls[0].url.includes("ariaseta-secret"));
  assert.ok(!String(calls[0].init.body).includes("ariaseta-secret"));
});

test("generate: HTTP status mapping", async () => {
  const cases: [number, string][] = [[400, "ai_bad_request"], [401, "ai_auth"], [403, "ai_auth"], [404, "ai_bad_request"], [429, "ai_rate_limited"], [500, "ai_unavailable"], [503, "ai_unavailable"]];
  for (const [status, error] of cases) {
    const result = await generateAriasetaJson({ ...base, fetchImpl: fakeFetch(status, { error: { message: "x" } }) });
    assert.deepEqual(result, { ok: false, error }, `HTTP ${status}`);
  }
});

test("generate: network failure, invalid JSON body, timeout", async () => {
  const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  assert.deepEqual(await generateAriasetaJson({ ...base, fetchImpl: down }), { ok: false, error: "ai_network" });
  assert.deepEqual(await generateAriasetaJson({ ...base, fetchImpl: fakeFetch(200, "not json") }), { ok: false, error: "ai_failed" });
  const hang = ((_url: string, init: RequestInit) =>
    new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)))) as unknown as typeof fetch;
  assert.deepEqual(await generateAriasetaJson({ ...base, fetchImpl: hang, timeoutMs: 10 }), { ok: false, error: "ai_timeout" });
});
