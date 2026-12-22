/**
 * Tests for src/lib/rag-client.ts — native Next.js RAG pipeline.
 *
 * All tests are mock-based: no live network calls to Qdrant, Gemini, or Ariaseta.
 * Live integration tests (marked with [LIVE]) are not included here — they require
 * real credentials and are verified manually / as part of end-to-end testing.
 */
import { test, describe, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  getRagConfig,
  askRag,
  type RagConfig,
  type AskRagOptions,
} from "@/lib/rag-client";

// ── Helpers ───────────────────────────────────────────────────────────────────

const MOCK_CONFIG: RagConfig = {
  geminiApiKey: "test-gemini-key",
  qdrantUrl: "https://qdrant.example.com",
  qdrantApiKey: "test-qdrant-key",
  llmBaseUrl: "https://llm.example.com/v1",
  llmApiKey: "test-llm-key",
  llmModel: "deepseek-v4-flash",
};

/** Create a mock embedding response (3072 dims, all 0.1). */
function mockEmbeddingBody() {
  return { embedding: { values: Array<number>(3072).fill(0.1) } };
}

/** Create a mock Qdrant search response with n chunks. */
function mockQdrantBody(n: number, score = 0.85) {
  return {
    result: Array.from({ length: n }, (_, i) => ({
      id: `chunk-${i}`,
      score,
      payload: {
        content: `Ini adalah konten potongan dokumen nomor ${i + 1}. Berisi informasi tentang FoodLoop.`,
        metadata: {
          source_title: "FoodLoop AI Knowledge Base v1.0",
          loc: { pageNumber: i + 1 },
        },
      },
    })),
  };
}

/** Create a mock LLM chat completion response. */
function mockLlmBody(content: string, finish_reason = "stop") {
  return {
    choices: [{ finish_reason, message: { content } }],
    model: "deepseek-v4-flash",
    usage: { completion_tokens: 50, prompt_tokens: 300, total_tokens: 350 },
  };
}

type MockCall = { url: string; init?: RequestInit };

/**
 * Build a fetch mock that returns different responses for each URL pattern.
 * Order matters: first matching pattern wins.
 */
function buildFetch(
  routes: Array<{ pattern: string | RegExp; status: number; body: unknown; headers?: Record<string, string> }>,
  calls: MockCall[] = [],
): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    for (const route of routes) {
      const urlStr = String(url);
      const matches =
        typeof route.pattern === "string"
          ? urlStr.includes(route.pattern)
          : route.pattern.test(urlStr);
      if (matches) {
        return new Response(JSON.stringify(route.body), {
          status: route.status,
          headers: { "Content-Type": "application/json", ...(route.headers ?? {}) },
        });
      }
    }
    throw new TypeError(`No mock matched URL: ${String(url)}`);
  }) as unknown as typeof fetch;
}

function makeOptions(overrides: Partial<AskRagOptions> = {}): AskRagOptions {
  return { config: MOCK_CONFIG, question: "Apa itu FoodLoop?", ...overrides };
}

// ── getRagConfig ──────────────────────────────────────────────────────────────

describe("getRagConfig", () => {
  test("returns null when any required variable is missing", () => {
    assert.equal(getRagConfig({}), null);
    assert.equal(
      getRagConfig({
        GEMINI_API_KEY: "k",
        QDRANT_URL: "https://q.io",
        // QDRANT_API_KEY missing
        LITELLM_BASE_URL: "https://llm.io/v1",
        LITELLM_API_KEY: "k2",
      }),
      null,
    );
  });

  test("returns null when URLs are not HTTP/HTTPS", () => {
    assert.equal(
      getRagConfig({
        GEMINI_API_KEY: "k",
        QDRANT_URL: "ftp://invalid",
        QDRANT_API_KEY: "k2",
        LITELLM_BASE_URL: "https://llm.io/v1",
        LITELLM_API_KEY: "k3",
      }),
      null,
    );
  });

  test("returns config with all required fields when env is complete", () => {
    const cfg = getRagConfig({
      GEMINI_API_KEY: "gkey",
      QDRANT_URL: "https://qdrant.example.com/",
      QDRANT_API_KEY: "qkey",
      LITELLM_BASE_URL: "http://localhost:4000/v1/",
      LITELLM_API_KEY: "lkey",
    });
    assert.ok(cfg !== null);
    assert.equal(cfg!.geminiApiKey, "gkey");
    assert.equal(cfg!.qdrantApiKey, "qkey");
    // Trailing slashes stripped
    assert.equal(cfg!.qdrantUrl, "https://qdrant.example.com");
    assert.equal(cfg!.llmBaseUrl, "http://localhost:4000/v1");
    assert.equal(cfg!.llmModel, "deepseek-v4-flash"); // default
  });

  test("respects LITELLM_MODEL override", () => {
    const cfg = getRagConfig({
      GEMINI_API_KEY: "k",
      QDRANT_URL: "https://q.io",
      QDRANT_API_KEY: "k2",
      LITELLM_BASE_URL: "https://llm.io/v1",
      LITELLM_API_KEY: "k3",
      LITELLM_MODEL: "custom-model",
    });
    assert.ok(cfg !== null);
    assert.equal(cfg!.llmModel, "custom-model");
  });
});

// ── askRag — happy path ───────────────────────────────────────────────────────

describe("askRag — happy path", () => {
  test("full pipeline succeeds: returns answer and sources", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
        { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(3) },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("FoodLoop adalah aplikasi manajemen inventaris makanan.") },
      ],
      calls,
    );

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(result.ok);
    assert.ok(result.value.answer.length > 0);
    assert.equal(result.value.sources.length, 3);
    assert.equal(result.value.sources[0].title, "FoodLoop AI Knowledge Base v1.0");
    assert.equal(result.value.sources[0].page, 1);
    assert.ok(result.value.sources[0].excerpt.length > 0);

    // Verify call order: embed → qdrant → llm
    assert.ok(calls[0].url.includes("generativelanguage.googleapis.com"));
    assert.ok(calls[1].url.includes("qdrant.example.com"));
    assert.ok(calls[2].url.includes("llm.example.com"));
  });

  test("passes reasoning_effort=none to LLM request body", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
        { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
      ],
      calls,
    );

    await askRag(makeOptions({ fetchImpl: fetch }));
    const llmCall = calls.find((c) => c.url.includes("llm.example.com"));
    assert.ok(llmCall);
    const bodyStr = typeof llmCall!.init?.body === "string" ? llmCall!.init.body : "";
    const body = JSON.parse(bodyStr) as Record<string, unknown>;
    assert.equal(body.reasoning_effort, "none");
  });

  test("does not include API keys in URL — only in headers", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
        { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
      ],
      calls,
    );

    await askRag(makeOptions({ fetchImpl: fetch }));

    for (const call of calls) {
      // Gemini uses key in URL (standard Gemini API pattern); Qdrant and LLM must use headers
      if (call.url.includes("qdrant.example.com") || call.url.includes("llm.example.com")) {
        assert.ok(!call.url.includes("test-llm-key"), `LLM key leaked into URL: ${call.url}`);
        assert.ok(!call.url.includes("test-qdrant-key"), `Qdrant key leaked into URL: ${call.url}`);
      }
    }
  });

  test("appDataFacts is included in LLM user message when provided", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
        { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
      ],
      calls,
    );

    const appDataFacts = JSON.stringify({ jumlah_item: 5, batas_tersedia_sudah_lewat: [] });
    await askRag(makeOptions({ fetchImpl: fetch, appDataFacts }));

    const llmCall = calls.find((c) => c.url.includes("llm.example.com"));
    const body = JSON.parse(typeof llmCall!.init?.body === "string" ? llmCall!.init.body : "{}") as { messages: Array<{ role: string; content: string }> };
    const userMsg = body.messages.find((m) => m.role === "user")?.content ?? "";
    assert.ok(userMsg.includes("jumlah_item"), "appDataFacts not included in user message");
  });
});

// ── askRag — no relevant retrieval ───────────────────────────────────────────

describe("askRag — no relevant retrieval", () => {
  test("succeeds with empty sources when Qdrant returns no results", async () => {
    const fetchImpl = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: { result: [] } },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("Dokumen FoodLoop yang tersedia belum membahas hal ini.") },
    ]);

    const result = await askRag(makeOptions({ fetchImpl }));
    assert.ok(result.ok);
    assert.equal(result.value.sources.length, 0);
    assert.ok(result.value.answer.length > 0);
  });

  test("LLM receives explicit no-context marker when chunks are empty", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
        { pattern: "qdrant.example.com", status: 200, body: { result: [] } },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
      ],
      calls,
    );

    await askRag(makeOptions({ fetchImpl: fetch }));
    const llmCall = calls.find((c) => c.url.includes("llm.example.com"));
    const body = JSON.parse(typeof llmCall!.init?.body === "string" ? llmCall!.init.body : "{}") as { messages: Array<{ role: string; content: string }> };
    const userMsg = body.messages.find((m) => m.role === "user")?.content ?? "";
    assert.ok(
      userMsg.includes("Tidak ada potongan dokumen yang relevan"),
      "Expected no-context marker not found in user message",
    );
  });
});

// ── askRag — embedding failures ───────────────────────────────────────────────

describe("askRag — embedding failures", () => {
  test("returns embedding_failed on non-200 from Gemini", async () => {
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 400, body: { error: { message: "bad request" } } },
    ]);

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "embedding_failed");
  });

  test("returns llm_rate_limited on 429 from Gemini embedding", async () => {
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 429, body: {} },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_rate_limited");
  });

  test("returns embedding_failed when Gemini response has no values array", async () => {
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: { embedding: {} } },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "embedding_failed");
  });

  test("returns knowledge_timeout on embedding request abort", async () => {
    // Simulate abort by rejecting with DOMException AbortError synchronously
    const hangFetch = (() => {
      return Promise.reject(new DOMException("timeout", "TimeoutError"));
    }) as unknown as typeof fetch;
    const result = await askRag(makeOptions({ fetchImpl: hangFetch, timeoutMs: 50 }));
    assert.ok(!result.ok);
    // DOMException AbortError maps to knowledge_timeout in embedQuestion
    assert.ok(result.error === "knowledge_timeout" || result.error === "knowledge_network",
      `Unexpected error: ${result.error}`);
  });

  test("returns knowledge_network on embedding network failure", async () => {
    const failFetch = (() => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    const result = await askRag(makeOptions({ fetchImpl: failFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "knowledge_network");
  });
});

// ── askRag — Qdrant retrieval failures ───────────────────────────────────────

describe("askRag — Qdrant retrieval failures", () => {
  test("returns retrieval_failed on non-200 from Qdrant", async () => {
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 500, body: { status: { error: "internal" } } },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "retrieval_failed");
  });

  test("returns knowledge_network on Qdrant network failure", async () => {
    let callCount = 0;
    const mixFetch = (async (url: string | URL | Request) => {
      callCount++;
      if (String(url).includes("generativelanguage")) {
        return new Response(JSON.stringify(mockEmbeddingBody()), { status: 200 });
      }
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const result = await askRag(makeOptions({ fetchImpl: mixFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "knowledge_network");
    assert.equal(callCount, 2);
  });
});

// ── askRag — LLM failures ────────────────────────────────────────────────────

describe("askRag — LLM failures", () => {
  test("returns llm_auth on 401 from LLM", async () => {
    const mockFetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
      { pattern: "llm.example.com", status: 401, body: { error: { message: "unauthorized" } } },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: mockFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_auth");
  });

  test("returns llm_rate_limited on 429 from LLM", async () => {
    const mockFetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
      { pattern: "llm.example.com", status: 429, body: {} },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: mockFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_rate_limited");
  });

  test("returns llm_unavailable on 503 from LLM", async () => {
    const mockFetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
      { pattern: "llm.example.com", status: 503, body: {} },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: mockFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_unavailable");
  });

  test("returns llm_failed on empty LLM content", async () => {
    const mockFetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("") },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: mockFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_failed");
  });

  test("returns llm_failed on LLM invalid JSON response body", async () => {
    const mockFetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
      { pattern: "llm.example.com", status: 200, body: "not-json", headers: { "Content-Type": "text/plain" } },
    ]);
    const result = await askRag(makeOptions({ fetchImpl: mockFetch }));
    assert.ok(!result.ok);
    assert.equal(result.error, "llm_failed");
  });

  test("returns llm_timeout on LLM abort", async () => {
    let callCount = 0;
    const mixLlmFetch = (async (url: string | URL | Request) => {
      callCount++;
      const urlStr = String(url);
      if (urlStr.includes("generativelanguage")) {
        return new Response(JSON.stringify(mockEmbeddingBody()), { status: 200 });
      }
      if (urlStr.includes("qdrant.example.com")) {
        return new Response(JSON.stringify(mockQdrantBody(1)), { status: 200 });
      }
      // Simulate LLM timeout by rejecting with DOMException AbortError
      return Promise.reject(new DOMException("timeout", "TimeoutError"));
    }) as unknown as typeof fetch;
    const result = await askRag(makeOptions({ fetchImpl: mixLlmFetch, timeoutMs: 100 }));
    assert.ok(!result.ok);
    // DOMException AbortError maps to llm_timeout or knowledge_network
    assert.ok(
      result.error === "llm_timeout" || result.error === "knowledge_network",
      `Unexpected error: ${result.error}`,
    );
  });
});

// ── Source metadata handling ──────────────────────────────────────────────────

describe("askRag — source metadata", () => {
  test("deduplicates identical sources", async () => {
    const dupBody = {
      result: [
        {
          id: "a",
          score: 0.9,
          payload: {
            content: "Konten yang sama persis untuk pengujian duplikasi.",
            metadata: { source_title: "FoodLoop KB v1.0", loc: { pageNumber: 1 } },
          },
        },
        {
          id: "b",
          score: 0.88,
          payload: {
            content: "Konten yang sama persis untuk pengujian duplikasi.",
            metadata: { source_title: "FoodLoop KB v1.0", loc: { pageNumber: 1 } },
          },
        },
      ],
    };
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body: dupBody },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
    ]);

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(result.ok);
    assert.equal(result.value.sources.length, 1);
  });

  test("handles missing pageNumber gracefully (page=null)", async () => {
    const body = {
      result: [{
        id: "x",
        score: 0.95,
        payload: {
          content: "Potongan tanpa nomor halaman.",
          metadata: { source_title: "Test Doc" }, // no loc
        },
      }],
    };
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
    ]);

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(result.ok);
    assert.equal(result.value.sources[0].page, null);
    assert.equal(result.value.sources[0].title, "Test Doc");
  });

  test("uses fallback title when source_title is absent", async () => {
    const body = {
      result: [{
        id: "y",
        score: 0.9,
        payload: { content: "Potongan tanpa judul sumber.", metadata: {} },
      }],
    };
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
    ]);

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(result.ok);
    assert.equal(result.value.sources[0].title, "FoodLoop AI Knowledge Base");
  });

  test("excerpts are truncated to 280 characters", async () => {
    const longContent = "A".repeat(500);
    const body = {
      result: [{
        id: "z",
        score: 0.9,
        payload: { content: longContent, metadata: { source_title: "Test", loc: { pageNumber: 1 } } },
      }],
    };
    const fetch = buildFetch([
      { pattern: "generativelanguage.googleapis.com", status: 200, body: mockEmbeddingBody() },
      { pattern: "qdrant.example.com", status: 200, body },
      { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
    ]);

    const result = await askRag(makeOptions({ fetchImpl: fetch }));
    assert.ok(result.ok);
    assert.ok(result.value.sources[0].excerpt.length <= 280);
  });
});

// ── Embedding vector dimension ───────────────────────────────────────────────

describe("askRag — vector dimensions", () => {
  test("embedding with correct 3072 dimensions is forwarded to Qdrant", async () => {
    const calls: MockCall[] = [];
    const fetch = buildFetch(
      [
        { pattern: "generativelanguage.googleapis.com", status: 200, body: { embedding: { values: Array<number>(3072).fill(0.05) } } },
        { pattern: "qdrant.example.com", status: 200, body: mockQdrantBody(1) },
        { pattern: "llm.example.com", status: 200, body: mockLlmBody("ok") },
      ],
      calls,
    );

    await askRag(makeOptions({ fetchImpl: fetch }));

    const qdrantCall = calls.find((c) => c.url.includes("qdrant.example.com"));
    assert.ok(qdrantCall, "Qdrant was not called");
    const qdrantBody = JSON.parse(typeof qdrantCall!.init?.body === "string" ? qdrantCall!.init.body : "{}") as { vector?: number[] };
    assert.ok(Array.isArray(qdrantBody.vector), "vector field missing from Qdrant request");
    assert.equal(qdrantBody.vector!.length, 3072, `Expected 3072-dim vector, got ${qdrantBody.vector!.length}`);
  });
});

// ── Knowledge/ask route integration ──────────────────────────────────────────

describe("/api/knowledge/ask route — RAG integration", () => {
  test("route returns 503 not_configured when RAG env vars are absent", async () => {
    // Import the route POST handler; it reads process.env at call time.
    const { POST } = await import("@/app/api/knowledge/ask/route");
    // Temporarily clear relevant env vars
    const saved = {
      GEMINI_API_KEY: process.env.GEMINI_API_KEY,
      QDRANT_URL: process.env.QDRANT_URL,
      QDRANT_API_KEY: process.env.QDRANT_API_KEY,
      LITELLM_BASE_URL: process.env.LITELLM_BASE_URL,
      LITELLM_API_KEY: process.env.LITELLM_API_KEY,
    };
    for (const k of Object.keys(saved)) delete process.env[k];

    const req = new Request("http://localhost/api/knowledge/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Apa itu FoodLoop?" }),
    });
    const res = await POST(req);
    const json = await res.json() as { ok: boolean; error: string };
    assert.equal(res.status, 503);
    assert.equal(json.ok, false);
    assert.equal(json.error, "not_configured");

    // Restore
    for (const [k, v] of Object.entries(saved)) {
      if (v !== undefined) process.env[k] = v;
    }
  });

  test("route validates question length before calling RAG", async () => {
    const { POST } = await import("@/app/api/knowledge/ask/route");
    const req = new Request("http://localhost/api/knowledge/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "ab" }), // too short (< 3 chars)
    });
    const res = await POST(req);
    assert.equal(res.status, 400);
    const json = await res.json() as { ok: boolean; error: string };
    assert.equal(json.ok, false);
    assert.equal(json.error, "invalid_question");
  });

  test("route rejects invalid chatId format", async () => {
    const { POST } = await import("@/app/api/knowledge/ask/route");
    const req = new Request("http://localhost/api/knowledge/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Apa itu FoodLoop?", chatId: "not-a-uuid" }),
    });
    const res = await POST(req);
    assert.equal(res.status, 400);
    const json = await res.json() as { ok: boolean; error: string };
    assert.equal(json.ok, false);
    assert.equal(json.error, "invalid_question");
  });
});
