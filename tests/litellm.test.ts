// Test klien LiteLLM: format permintaan, pembacaan respons, laporan model yang menjawab, dan error.
// Tidak memanggil jaringan sungguhan; `fetch` diganti fungsi palsu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildChatBody, chatCompletionsUrl, extractChatText, generateStructuredJson, servedByFromHeaders } from "@/lib/litellm";

const request = { systemInstruction: "aturan", input: "data", schema: { type: "object" } };
type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, headers: Record<string, string> = {}, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  }) as unknown as typeof fetch;
}

const answer = (text: string, finish_reason = "stop") => ({ choices: [{ finish_reason, message: { content: text } }] });
const base = { baseUrl: "http://localhost:4000/v1", apiKey: "secret-key", model: "foodloop-primary", request };

console.warn = () => {};

test("url: trailing slashes are normalized", () => {
  assert.equal(chatCompletionsUrl("http://h:4000/v1/"), "http://h:4000/v1/chat/completions");
});

test("body: alias model, system + user messages, json_schema response_format", () => {
  const body = buildChatBody("foodloop-primary", request);
  assert.equal(body.model, "foodloop-primary");
  assert.deepEqual(body.messages, [{ role: "system", content: "aturan" }, { role: "user", content: "data" }]);
  assert.equal(body.response_format.type, "json_schema");
  assert.deepEqual(body.response_format.json_schema.schema, { type: "object" });
});

test("body: reasoning is disabled so a reasoning model cannot truncate its own answer", () => {
  // deepseek-v4-flash memakai ~1.800-3.300 token reasoning di dalam max_tokens pada effort default,
  // sehingga finish_reason=length dan JSON terpotong. reasoning_effort "none" mematikannya.
  assert.equal(buildChatBody("foodloop-primary", request).reasoning_effort, "none");
  assert.equal(buildChatBody("foodloop-primary", request, { mimeType: "image/jpeg", base64: "AAAA" }).reasoning_effort, "none");
});

test("extract: content, truncated, empty, garbage", () => {
  assert.deepEqual(extractChatText(answer(' {"a":1} ')), { ok: true, text: '{"a":1}' });
  assert.deepEqual(extractChatText(answer("{}", "length")), { ok: false, error: "ai_incomplete" });
  assert.deepEqual(extractChatText(answer("")), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractChatText({ choices: [] }), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractChatText("garbage"), { ok: false, error: "ai_failed" });
});

test("servedBy: primary vs fallback is never confused", () => {
  const primary = new Headers({ "x-litellm-model-group": "foodloop-primary", "x-litellm-attempted-fallbacks": "0" });
  assert.equal(servedByFromHeaders(primary, "foodloop-primary"), "foodloop-primary");
  const fallback = new Headers({ "x-litellm-model-group": "foodloop-ariaseta", "x-litellm-attempted-fallbacks": "1" });
  assert.equal(servedByFromHeaders(fallback, "foodloop-primary"), "foodloop-ariaseta (cadangan untuk foodloop-primary)");
  assert.equal(servedByFromHeaders(new Headers(), "foodloop-primary"), "foodloop-primary");
});

test("generate: key only in Authorization header; returns text and servedBy", async () => {
  const calls: Call[] = [];
  const result = await generateStructuredJson({
    ...base,
    fetchImpl: fakeFetch(200, answer("{}"), { "x-litellm-model-group": "foodloop-primary" }, calls),
  });
  assert.deepEqual(result, { ok: true, text: "{}", servedBy: "foodloop-primary" });
  assert.equal(calls[0].url, "http://localhost:4000/v1/chat/completions");
  assert.equal((calls[0].init.headers as Record<string, string>).Authorization, "Bearer secret-key");
  assert.ok(!calls[0].url.includes("secret-key"));
  assert.ok(!String(calls[0].init.body).includes("secret-key"));
});

test("generate: HTTP status mapping", async () => {
  const cases: [number, string][] = [[400, "ai_bad_request"], [401, "ai_auth"], [404, "ai_bad_request"], [429, "ai_rate_limited"], [500, "ai_unavailable"], [503, "ai_unavailable"]];
  for (const [status, error] of cases) {
    const result = await generateStructuredJson({ ...base, fetchImpl: fakeFetch(status, { error: { message: "x" } }) });
    assert.deepEqual(result, { ok: false, error }, `HTTP ${status}`);
  }
});

test("generate: network failure, invalid JSON body, timeout", async () => {
  const down = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
  assert.deepEqual(await generateStructuredJson({ ...base, fetchImpl: down }), { ok: false, error: "ai_network" });
  assert.deepEqual(await generateStructuredJson({ ...base, fetchImpl: fakeFetch(200, "not json") }), { ok: false, error: "ai_failed" });
  const hang = ((_url: string, init: RequestInit) =>
    new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)))) as unknown as typeof fetch;
  assert.deepEqual(await generateStructuredJson({ ...base, fetchImpl: hang, timeoutMs: 10 }), { ok: false, error: "ai_timeout" });
});
