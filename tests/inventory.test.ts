// Unit test domain Inventory: validasi, CRUD murni, filter, dan pembacaan data tersimpan.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createFoodItem, filterByCategory, formatDateOnly, isValidDateOnly, parseStoredItems,
  toFormValues, updateFoodItem, validateFoodInput, type FoodItem,
} from "@/lib/inventory";

const form = { name: " Nasi ", category: "makanan-siap", quantity: "2.5", unit: "porsi", availableUntil: "2026-12-14" };

test("validate: valid input is trimmed and parsed", () => {
  const r = validateFoodInput(form);
  assert.deepEqual(r, { ok: true, value: { name: "Nasi", category: "makanan-siap", quantity: 2.5, unit: "porsi", availableUntil: "2026-12-14" } });
});

test("validate: empty date is omitted, not stored as empty string", () => {
  const r = validateFoodInput({ ...form, availableUntil: "" });
  assert.ok(r.ok);
  assert.equal("availableUntil" in r.value, false);
});

test("validate: each invalid field gets its own message", () => {
  const r = validateFoodInput({ name: "", category: "x", quantity: "abc", unit: "", availableUntil: "2026-02-30" });
  assert.equal(r.ok, false);
  if (!r.ok) assert.deepEqual(Object.keys(r.errors).sort(), ["availableUntil", "category", "name", "quantity", "unit"]);
  for (const q of ["0", "-1", "", "Infinity"]) assert.equal(validateFoodInput({ ...form, quantity: q }).ok, false, `quantity ${q}`);
  assert.equal(validateFoodInput({ ...form, name: "a".repeat(81) }).ok, false);
});

test("dates: only real calendar dates are valid; display has no timezone shift", () => {
  assert.equal(isValidDateOnly("2028-02-29"), true);
  assert.equal(isValidDateOnly("2026-02-29"), false);
  assert.equal(isValidDateOnly("2026-1-5"), false);
  assert.equal(formatDateOnly("2026-12-01"), "1 Des 2026");
});

test("create/update keep id and createdAt stable", () => {
  const input = { name: "Roti", category: "roti-serealia" as const, quantity: 3, unit: "bungkus" };
  const item = createFoodItem(input, new Date("2026-12-12T01:00:00Z"), () => "id-1");
  assert.deepEqual(item, { id: "id-1", ...input, createdAt: "2026-12-12T01:00:00.000Z" });
  const updated = updateFoodItem(item, { ...input, quantity: 1, availableUntil: "2026-12-13" });
  assert.equal(updated.id, "id-1");
  assert.equal(updated.createdAt, item.createdAt);
  assert.equal(updated.quantity, 1);
  const cleared = updateFoodItem(updated, { ...input, availableUntil: "" });
  assert.equal("availableUntil" in cleared, false);
  assert.deepEqual(toFormValues(updated).availableUntil, "2026-12-13");
});

test("filter by category", () => {
  const a = { id: "a", name: "A", category: "minuman", quantity: 1, unit: "liter", createdAt: "2026-12-01T00:00:00Z" } as FoodItem;
  const b = { ...a, id: "b", category: "lainnya" } as FoodItem;
  assert.deepEqual(filterByCategory([a, b], "all"), [a, b]);
  assert.deepEqual(filterByCategory([a, b], "lainnya"), [b]);
});

test("stored data: corrupted entries are dropped, valid ones kept", () => {
  const ok = { id: "a", name: "Apel", category: "sayur-buah", quantity: 2, unit: "kg", createdAt: "2026-12-01T00:00:00.000Z" };
  const data = [ok, { ...ok, id: "" }, { ...ok, quantity: -1 }, { ...ok, category: "x" }, { ...ok, availableUntil: "kemarin" }, null, "x"];
  assert.deepEqual(parseStoredItems(data), [ok]);
  assert.deepEqual(parseStoredItems({ not: "array" }), []);
});
