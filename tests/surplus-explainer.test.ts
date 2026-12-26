// Test logika Surplus Explainer: validasi input, fakta deterministik, dan validasi output AI.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildExplainerFacts,
  buildExplainerRequest,
  errorMessage,
  parseExplainRequest,
  parseExplanation,
  type ExplainErrorCode,
} from "@/lib/surplus-explainer";

const today = "2026-12-09";

function item(id: string, quantity: number, unit: string, availableUntil?: string) {
  return {
    id,
    name: `Item ${id}`,
    category: "minuman" as const,
    quantity,
    unit,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...(availableUntil ? { availableUntil } : {}),
  };
}

// ---- validasi input ----
test("request: rejects non-object, invalid today, non-array items, invalid item", () => {
  assert.deepEqual(parseExplainRequest(null), { ok: false, error: "invalid_request" });
  assert.deepEqual(parseExplainRequest({ items: [item("a", 1, "pcs")] }), { ok: false, error: "invalid_request" });
  assert.deepEqual(parseExplainRequest({ items: [item("a", 1, "pcs")], today: "2026-02-30" }), {
    ok: false,
    error: "invalid_request",
  });
  assert.deepEqual(parseExplainRequest({ items: "x", today }), { ok: false, error: "invalid_request" });
  const withBadItem = { items: [item("a", 1, "pcs"), { ...item("b", 1, "pcs"), quantity: -1 }], today };
  assert.deepEqual(parseExplainRequest(withBadItem), { ok: false, error: "invalid_request" });
});

test("request: empty inventory has its own code so the provider is never called", () => {
  assert.deepEqual(parseExplainRequest({ items: [], today }), { ok: false, error: "empty_inventory" });
});

test("request: more than 200 items rejected; valid request passes", () => {
  const many = Array.from({ length: 201 }, (_, i) => item(String(i), 1, "pcs"));
  assert.equal(parseExplainRequest({ items: many, today }).ok, false);
  assert.equal(parseExplainRequest({ items: [item("a", 2, "liter", "2026-12-10")], today }).ok, true);
});

// ---- fakta dihitung kode ----
test("facts come from computeInsights; allowed numbers cover the facts only", () => {
  const { facts, allowedNumbers } = buildExplainerFacts(
    [item("a", 2, "liter", "2026-12-09"), item("b", 500, "ml", "2026-12-12"), item("c", 3, "pcs", "2026-12-01")],
    today,
  );
  assert.equal(facts.totalItems, 3);
  assert.deepEqual(
    facts.expiringSoon.map((x) => x.daysLeft),
    [0, 3],
  );
  assert.equal(facts.expired.length, 1);
  for (const n of [2, 500, 3, 0, 9, 12, 2026, 1]) assert.ok(allowedNumbers.has(n), `missing ${n}`);
  assert.equal(allowedNumbers.has(7), false);
});

test("request for the provider carries instructions, facts as JSON, and the schema", () => {
  const { facts } = buildExplainerFacts([item("a", 2, "liter", "2026-12-10")], today);
  const request = buildExplainerRequest(facts);
  assert.match(request.systemInstruction, /HANYA fakta/);
  assert.ok(request.input.includes(JSON.stringify(facts)));
  assert.deepEqual(request.schema.required, ["summary", "observations", "risks", "suggestions", "limitations"]);
});

// ---- struktur output ----
const allowed = new Set([0, 1, 2, 3, 9, 12, 2026, 500]);
const good = {
  summary: "Ada 2 item yang perlu segera dipakai.",
  observations: ["Item a tersedia sampai 9 Desember 2026."],
  risks: ["Item a bisa tidak terpakai bila tidak diprioritaskan."],
  suggestions: ["Pakai 500 ml dulu."],
  limitations: ["Hanya berdasarkan data yang dicatat."],
};

test("output: valid structure passes and is trimmed", () => {
  const result = parseExplanation(JSON.stringify({ ...good, summary: `  ${good.summary} ` }), allowed);
  assert.deepEqual(result, { ok: true, value: good });
});

test("output: invalid JSON or wrong shape rejected", () => {
  assert.deepEqual(parseExplanation("not json", allowed), { ok: false, error: "ai_failed" });
  assert.equal(parseExplanation(JSON.stringify({ ...good, summary: "" }), allowed).ok, false);
  assert.equal(parseExplanation(JSON.stringify({ ...good, observations: "x" }), allowed).ok, false);
  assert.equal(parseExplanation(JSON.stringify({ ...good, suggestions: [1] }), allowed).ok, false);
  const missingLimitations = { summary: good.summary, observations: good.observations, risks: good.risks, suggestions: good.suggestions };
  const { risks: _omit, ...missingRisks } = good;
  void _omit;
  assert.equal(parseExplanation(JSON.stringify(missingRisks), allowed).ok, false);
  assert.equal(parseExplanation(JSON.stringify(missingLimitations), allowed).ok, false);
});

// ---- konsistensi angka ----
test("output: numbers not present in the facts are rejected", () => {
  assert.deepEqual(parseExplanation(JSON.stringify({ ...good, summary: "Ada 7 item berisiko." }), allowed), {
    ok: false,
    error: "ai_ungrounded",
  });
  assert.equal(parseExplanation(JSON.stringify({ ...good, suggestions: ["Sisa 2,5 kg."] }), allowed).ok, false);
});

test("every error code has an Indonesian message", () => {
  const codes: ExplainErrorCode[] = [
    "invalid_request",
    "empty_inventory",
    "not_configured",
    "ai_failed",
    "ai_incomplete",
    "ai_ungrounded",
    "ai_auth",
    "ai_rate_limited",
    "ai_unavailable",
    "ai_bad_request",
    "ai_network",
    "ai_timeout",
  ];
  for (const code of codes) assert.ok(errorMessage(code).length > 10, code);
});
