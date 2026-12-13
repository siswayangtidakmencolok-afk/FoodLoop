// Unit test Reports: prioritas, rekomendasi berbasis aturan, dan keterbatasan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport } from "@/lib/report";
import type { FoodItem } from "@/lib/inventory";

const today = "2026-12-12";
const mk = (id: string, extra: Partial<FoodItem>): FoodItem =>
  ({ id, name: id, category: "makanan-siap", quantity: 1, unit: "porsi", createdAt: "2026-12-01T00:00:00.000Z", ...extra }) as FoodItem;

test("empty inventory: no priorities, no recommendations, limitations still shown", () => {
  const r = buildReport([], today);
  assert.equal(r.totalItems, 0);
  assert.deepEqual(r.priorities, []);
  assert.deepEqual(r.recommendations, []);
  assert.ok(r.limitations.length > 0);
});

test("priorities: expired, today, soon, no date — in that order, with reasons", () => {
  const r = buildReport([
    mk("tanpa", {}), mk("segera", { availableUntil: "2026-12-14" }), mk("hari", { availableUntil: today }),
    mk("lewat", { availableUntil: "2026-12-10" }), mk("aman", { availableUntil: "2026-12-30" }),
  ], today);
  assert.deepEqual(r.priorities.map((p) => [p.id, p.level]), [["lewat", "lewat"], ["hari", "hari-ini"], ["segera", "segera"], ["tanpa", "tanpa-tanggal"]]);
  assert.match(r.priorities[2].reason, /2 hari lagi/);
  assert.ok(r.priorities.every((p) => p.reason.length > 0));
});

test("recommendations appear only when the data supports them", () => {
  const onlySafe = buildReport([mk("a", { availableUntil: "2026-12-30", category: "minuman" }), mk("b", { availableUntil: "2026-12-30" })], today);
  assert.deepEqual(onlySafe.recommendations.map((r) => r.title), ["Catat persediaan secara rutin"]);

  const r = buildReport([
    mk("a", { availableUntil: "2026-12-10", quantity: 2, unit: "kg" }), mk("b", { availableUntil: today }),
    mk("c", {}), mk("d", { category: "minuman", availableUntil: "2026-12-30" }),
  ], today);
  const titles = r.recommendations.map((x) => x.title);
  assert.ok(titles.includes("Periksa 1 item yang batas tersedianya sudah lewat"));
  assert.ok(titles.includes("Prioritaskan 1 item yang batas tersedianya dalam 3 hari"));
  assert.ok(titles.includes("Pertimbangkan redistribusi makanan yang masih layak"));
  assert.ok(titles.includes("Evaluasi jumlah pembelian kategori Makanan Siap Saji"));
  assert.ok(titles.includes("Lengkapi tanggal untuk 1 item"));
  const prio = r.recommendations.find((x) => x.title.startsWith("Prioritaskan"))!;
  assert.match(prio.why, /2 kg, 1 porsi/);
});

test("categories have counts and rounded percentages from actual data", () => {
  const r = buildReport([mk("a", {}), mk("b", {}), mk("c", { category: "minuman" })], today);
  assert.deepEqual(r.categories, [{ label: "Makanan Siap Saji", count: 2, percent: 67 }, { label: "Minuman", count: 1, percent: 33 }]);
});
