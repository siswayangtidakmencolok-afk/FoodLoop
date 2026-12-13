// Test renderer Markdown jawaban AI: struktur blok dan inline, tanpa mengeksekusi HTML.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBlocks, tokenizeInline } from "@/lib/markdown";

test("blocks: headings, paragraphs, lists, nested items, rules", () => {
  const md = "### Judul\nBaris satu\nbaris dua\n\n* a\n    * a1\n1. satu\n2. dua\n---\nAkhir";
  assert.deepEqual(parseBlocks(md), [
    { type: "heading", level: 3, text: "Judul" },
    { type: "paragraph", text: "Baris satu baris dua" },
    { type: "list", ordered: false, items: [{ text: "a", depth: 0 }, { text: "a1", depth: 2 }] },
    { type: "list", ordered: true, items: [{ text: "satu", depth: 0 }, { text: "dua", depth: 0 }] },
    { type: "rule" },
    { type: "paragraph", text: "Akhir" },
  ]);
});

test("inline: bold, italic, code become elements; unmatched markers stay text", () => {
  assert.deepEqual(tokenizeInline("A **tebal** dan *miring* serta `kode` lalu 2 * 3"), [
    { type: "text", text: "A " }, { type: "strong", text: "tebal" }, { type: "text", text: " dan " },
    { type: "em", text: "miring" }, { type: "text", text: " serta " }, { type: "code", text: "kode" },
    { type: "text", text: " lalu 2 * 3" },
  ]);
});

test("HTML in model output is kept as plain text, never parsed", () => {
  assert.deepEqual(tokenizeInline('<img src=x onerror="alert(1)"> **ok**'), [
    { type: "text", text: '<img src=x onerror="alert(1)"> ' }, { type: "strong", text: "ok" },
  ]);
});
