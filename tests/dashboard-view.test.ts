// Unit tests untuk view-model Dashboard: hanya data nyata, tanpa angka buatan.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildDashboardView,
  DASHBOARD_PRIORITY_LIMIT,
  DASHBOARD_RECENT_LIMIT,
  windowLabelFor,
} from "@/lib/dashboard-view";
import type { FoodItem } from "@/lib/inventory";

const TODAY = "2026-12-23";

function item(id: string, overrides: Partial<FoodItem> = {}): FoodItem {
  return {
    id,
    name: `Item ${id}`,
    category: "sayur-buah",
    quantity: 2,
    unit: "kg",
    createdAt: "2026-12-20T00:00:00.000Z",
    ...overrides,
  } as FoodItem;
}

test("metrics reflect real inventory counts including empty inventory", () => {
  const empty = buildDashboardView([], TODAY);
  assert.deepEqual(empty.metrics, { totalItems: 0, expiringSoon: 0, expired: 0, withoutDate: 0, categoryCount: 0 });
  assert.equal(empty.recentRows.length, 0);
  assert.equal(empty.priorityCards.length, 0);
  assert.equal(empty.categories.length, 0);
  assert.equal(empty.atRiskByUnit.length, 0);
  assert.match(empty.riskPatternNote, /Belum ada item di dalam jendela risiko/);
});

test("metrics count expiring, expired, and undated items from recorded dates only", () => {
  const view = buildDashboardView(
    [
      item("a", { availableUntil: "2026-12-23" }),           // hari ini
      item("b", { availableUntil: "2026-12-25" }),            // dalam 3 hari
      item("c", { availableUntil: "2026-12-31" }),           // jauh
      item("d", { availableUntil: "2026-12-21" }),           // lewat
      item("e", { name: "Tanpa tanggal" }),                  // tanpa tanggal
    ],
    TODAY,
  );
  assert.deepEqual(view.metrics, { totalItems: 5, expiringSoon: 2, expired: 1, withoutDate: 1, categoryCount: 1 });
});

test("window labels distinguish passed, today, soon, later, and undated", () => {
  assert.deepEqual(windowLabelFor(item("x"), TODAY), { label: "Tanpa tanggal", level: "tanpa-tanggal" });
  assert.equal(windowLabelFor(item("x", { availableUntil: "2026-12-22" }), TODAY).level, "lewat");
  assert.equal(windowLabelFor(item("x", { availableUntil: TODAY }), TODAY).level, "hari-ini");
  assert.equal(windowLabelFor(item("x", { availableUntil: "2026-12-25" }), TODAY).level, "segera");
  const later = windowLabelFor(item("x", { availableUntil: "2026-12-31" }), TODAY);
  assert.equal(later.level, "jauh");
  assert.equal(later.label, "8 hari lagi");
});

test("recent rows sort by createdAt descending and cap at the dashboard limit", () => {
  const many = Array.from({ length: DASHBOARD_RECENT_LIMIT + 3 }, (_, i) =>
    item(`i${i}`, { createdAt: `2026-12-${String(10 + i).padStart(2, "0")}T00:00:00.000Z`, availableUntil: "2026-12-30" }),
  );
  const rows = buildDashboardView(many, TODAY).recentRows;
  assert.equal(rows.length, DASHBOARD_RECENT_LIMIT);
  assert.ok(rows[0].name.endsWith(String(DASHBOARD_RECENT_LIMIT + 2)));
  assert.ok(rows.every((r) => r.quantityText === "2 kg" && r.windowLabel === "7 hari lagi"));
});

test("priority cards reuse report ordering and cap at three; categories carry real percentages", () => {
  const view = buildDashboardView(
    [
      item("old", { availableUntil: "2026-12-20" }),
      item("today", { availableUntil: TODAY, category: "makanan-siap" }),
      item("soon", { availableUntil: "2026-12-24", category: "makanan-siap" }),
      item("nodate", { category: "minuman" }),
      item("far", { availableUntil: "2026-12-30", category: "minuman" }),
    ],
    TODAY,
  );
  assert.equal(view.priorityCards.length, DASHBOARD_PRIORITY_LIMIT);
  assert.equal(view.priorityCards[0].level, "lewat");
  assert.ok(view.priorityCards.slice(0, 3).every((c) => c.reason.length > 0));
  assert.equal(view.categories.length, 3);
  const percentSum = view.categories.reduce((acc, c) => acc + c.percent, 0);
  assert.ok(Math.abs(percentSum - 100) <= 2);
  const counts = view.categories.map((c) => c.count);
  assert.deepEqual(counts.sort((a, b) => a - b), [1, 2, 2]);
});

test("at-risk per unit only aggregates expiring and expired items", () => {
  const view = buildDashboardView(
    [
      item("r1", { unit: "porsi", quantity: 5, availableUntil: TODAY }),
      item("r2", { unit: "porsi", quantity: 2, availableUntil: "2026-12-22" }),
      item("safe", { unit: "porsi", quantity: 9, availableUntil: "2026-12-30" }),
    ],
    TODAY,
  );
  assert.equal(view.atRiskByUnit.length, 1);
  assert.equal(view.atRiskByUnit[0].unit, "porsi");
  assert.equal(view.atRiskByUnit[0].quantity, 7);
  assert.equal(view.atRiskByUnit[0].count, 2);
  assert.match(view.riskPatternNote, /1 item sudah melewati batas/);
});
