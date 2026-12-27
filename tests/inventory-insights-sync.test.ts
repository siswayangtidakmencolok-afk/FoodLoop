// Tests for Inventory status/sort helpers and Inventory -> Waste Insights synchronization.
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeInsights } from "@/lib/insights";
import {
  createFoodItem,
  filterByStatus,
  getInventoryItemStatus,
  parseStoredItems,
  sortInventoryItems,
  updateFoodItem,
} from "@/lib/inventory";
import { buildReport } from "@/lib/report";

const TODAY = "2026-12-27";

test("status filtering, sorting, and imageId persistence", () => {
  const a = createFoodItem({ name: "Pisang", category: "sayur-buah", quantity: 2, unit: "pcs", availableUntil: "2026-12-28", imageId: "img-1" });
  const b = createFoodItem({ name: "Susu", category: "susu-telur", quantity: 1, unit: "liter", availableUntil: "2026-12-25" });
  const c = createFoodItem({ name: "Beras", category: "roti-serealia", quantity: 5, unit: "kg" });

  assert.equal(getInventoryItemStatus(a, TODAY), "soon");
  assert.equal(getInventoryItemStatus(b, TODAY), "expired");
  assert.equal(getInventoryItemStatus(c, TODAY), "no-date");

  assert.equal(filterByStatus([a, b, c], "soon", TODAY).length, 1);
  assert.equal(filterByStatus([a, b, c], "expired", TODAY).length, 1);
  assert.equal(sortInventoryItems([a, b, c], "date-asc")[0].id, b.id);

  const parsed = parseStoredItems(JSON.parse(JSON.stringify([a, b, c])));
  assert.equal(parsed[0].imageId, "img-1");
});

test("cross-page synchronization: add, edit date, and delete update Insights and Report", () => {
  const item = createFoodItem({
    name: "Tomat",
    category: "sayur-buah",
    quantity: 3,
    unit: "pcs",
    availableUntil: "2026-12-28",
    imageId: "img-tomat",
  });
  let items = [item];

  // After add
  let ins = computeInsights(items, TODAY);
  const rep = buildReport(items, TODAY);
  assert.equal(ins.totalItems, 1);
  assert.equal(ins.expiringSoon.length, 1);
  assert.equal(rep.priorities[0].id, item.id);

  // After editing date to past
  items = [updateFoodItem(item, { name: "Tomat", category: "sayur-buah", quantity: 3, unit: "pcs", availableUntil: "2026-12-20", imageId: "img-tomat" })];
  ins = computeInsights(items, TODAY);
  assert.equal(ins.expiringSoon.length, 0);
  assert.equal(ins.expired.length, 1);

  // After delete
  items = [];
  ins = computeInsights(items, TODAY);
  assert.equal(ins.totalItems, 0);
});
