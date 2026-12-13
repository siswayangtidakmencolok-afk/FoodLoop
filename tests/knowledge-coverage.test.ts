import { test } from "node:test";
import assert from "node:assert/strict";
import { knowledgeCoverage } from "@/lib/knowledge-coverage";

test("coverage: no sources means not document-based", () => {
  assert.equal(knowledgeCoverage("Jawaban apa pun", 0), "none");
});

test("coverage: retrieved chunks that do not answer are not shown as document-based", () => {
  const answer = "Dokumen FoodLoop yang tersedia belum membahas hal ini.\n\n**Pengetahuan umum (bukan dari dokumen FoodLoop):** ...";
  assert.equal(knowledgeCoverage(answer, 4), "not_covered");
  assert.equal(knowledgeCoverage("dokumen foodloop yang tersedia tidak memuat jawabannya", 2), "not_covered");
});

test("coverage: retrieved chunks with a normal answer are document-based", () => {
  assert.equal(knowledgeCoverage("Urutan sumber: fakta aplikasi, dokumen RAG, pengetahuan umum.", 4), "documents");
});
