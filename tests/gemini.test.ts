// Test klien Gemini: format permintaan, pembacaan respons, dan penanganan error.
// Tidak memanggil jaringan sungguhan; `fetch` diganti fungsi palsu.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInteractionBody, extractInteractionText, generateStructuredJson } from "@/lib/gemini";

const request = { systemInstruction: "aturan", input: "data", schema: { type: "object" } };

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, calls: Call[] = []): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

const completed = (text: string) => ({
  status: "completed",
  steps: [{ type: "thought" }, { type: "model_output", content: [{ type: "text", text }] }],
});

// Matikan console.warn selama test agar keluaran tetap bersih.
console.warn = () => {};

test("body: model, system_instruction, JSON response_format, store false", () => {
  const body = buildInteractionBody("m", request);
  assert.equal(body.model, "m");
  assert.equal(body.system_instruction, "aturan");
  assert.equal(body.input, "data");
  assert.deepEqual(body.response_format, { type: "text", mime_type: "application/json", schema: { type: "object" } });
  assert.equal(body.store, false);
});

test("extract: text from model_output steps only", () => {
  assert.deepEqual(extractInteractionText(completed('{"a":1}')), { ok: true, text: '{"a":1}' });
});

test("extract: incomplete, failed, empty, garbage are errors", () => {
  assert.deepEqual(extractInteractionText({ status: "incomplete", steps: [] }), { ok: false, error: "ai_incomplete" });
  assert.deepEqual(extractInteractionText({ status: "failed", steps: [] }), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractInteractionText({ status: "completed", steps: [] }), { ok: false, error: "ai_failed" });
  assert.deepEqual(extractInteractionText("garbage"), { ok: false, error: "ai_failed" });
});

test("generate: key only in header, never in URL; returns text", async () => {
  const calls: Call[] = [];
  const result = await generateStructuredJson({ apiKey: "secret-key", request, fetchImpl: fakeFetch(200, completed("{}"), calls) });
  assert.deepEqual(result, { ok: true, text: "{}" });
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes("secret-key"));
  assert.equal((calls[0].init.headers as Record<string, string>)["x-goog-api-key"], "secret-key");
  assert.ok(!String(calls[0].init.body).includes("secret-key"));
});

test("generate: HTTP status mapping", async () => {
  const cases: [number, string][] = [
    [400, "ai_bad_request"],
    [401, "ai_auth"],
    [403, "ai_auth"],
    [404, "ai_bad_request"],
    [429, "ai_rate_limited"],
    [500, "ai_unavailable"],
    [503, "ai_unavailable"],
  ];
  for (const [status, error] of cases) {
    const result = await generateStructuredJson({
      apiKey: "k",
      request,
      fetchImpl: fakeFetch(status, { error: { code: "x", message: "y" } }),
    });
    assert.deepEqual(result, { ok: false, error }, `HTTP ${status}`);
  }
});

test("generate: non-JSON 200 body is a failure, not a crash", async () => {
  const result = await generateStructuredJson({ apiKey: "k", request, fetchImpl: fakeFetch(200, "<html>") });
  assert.deepEqual(result, { ok: false, error: "ai_failed" });
});

test("generate: network error and timeout", async () => {
  const boom = (async () => {
    throw new TypeError("fetch failed");
  }) as unknown as typeof fetch;
  assert.deepEqual(await generateStructuredJson({ apiKey: "k", request, fetchImpl: boom }), { ok: false, error: "ai_network" });

  const hang = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
    })) as unknown as typeof fetch;
  assert.deepEqual(await generateStructuredJson({ apiKey: "k", request, fetchImpl: hang, timeoutMs: 20 }), {
    ok: false,
    error: "ai_timeout",
  });
});
