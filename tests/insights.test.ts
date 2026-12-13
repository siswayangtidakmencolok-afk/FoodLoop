// Unit test Waste Insights: perhitungan deterministik dari data inventory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeInsights, daysBetween, EXPIRING_SOON_DAYS, toLocalDateString } from "@/lib/insights";
import type { FoodItem } from "@/lib/inventory";

const base = { category: "makanan-siap", unit: "porsi", createdAt: "2026-12-01T00:00:00.000Z" } as const;
const item = (id: string, extra: Partial<FoodItem>): FoodItem => ({ id, name: id, quantity: 1, ...base, ...extra }) as FoodItem;
const today = "2026-12-12";

test("empty inventory gives zeros and empty lists", () => {
  assert.deepEqual(computeInsights([], today), {
    totalItems: 0, byCategory: [], expiringSoon: [], expired: [], withoutDate: 0, atRiskByUnit: [], quantityByUnit: [],
  });
});

test("daysBetween counts calendar days across month/year and DST-free", () => {
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
  assert.equal(daysBetween("2026-12-12", "2026-12-10"), -2);
  assert.equal(toLocalDateString(new Date(2026, 0, 5)), "2026-01-05");
});

test("classification: expired, today, window edge, outside window, no date", () => {
  const items = [
    item("lewat", { availableUntil: "2026-12-11" }),
    item("hari-ini", { availableUntil: today }),
    item("batas", { availableUntil: "2026-12-15" }),
    item("aman", { availableUntil: "2026-12-16" }),
    item("tanpa", {}),
  ];
  const r = computeInsights(items, today);
  assert.equal(EXPIRING_SOON_DAYS, 3);
  assert.deepEqual(r.expired.map((i) => i.id), ["lewat"]);
  assert.deepEqual(r.expiringSoon.map((e) => [e.item.id, e.daysLeft]), [["hari-ini", 0], ["batas", 3]]);
  assert.equal(r.withoutDate, 1);
  assert.equal(r.totalItems, 5);
});

test("quantities are never summed across different units", () => {
  const items = [
    item("a", { quantity: 2, unit: "kg", availableUntil: today }),
    item("b", { quantity: 0.1, unit: "kg", availableUntil: "2026-12-10" }),
    item("c", { quantity: 0.2, unit: "kg" }),
    item("d", { quantity: 500, unit: "gram", availableUntil: today }),
    item("e", { quantity: 3, unit: "porsi", availableUntil: "2027-01-01" }),
  ];
  const r = computeInsights(items, today);
  assert.deepEqual(r.atRiskByUnit, [{ unit: "gram", quantity: 500, count: 1 }, { unit: "kg", quantity: 2.1, count: 2 }]);
  assert.deepEqual(r.quantityByUnit, [
    { unit: "gram", quantity: 500, count: 1 }, { unit: "kg", quantity: 2.3, count: 3 }, { unit: "porsi", quantity: 3, count: 1 },
  ]);
});

test("categories sorted by count then name", () => {
  const items = [item("a", { category: "minuman" }), item("b", { category: "lainnya" }), item("c", { category: "minuman" })];
  assert.deepEqual(computeInsights(items, today).byCategory, [{ category: "minuman", count: 2 }, { category: "lainnya", count: 1 }]);
});
