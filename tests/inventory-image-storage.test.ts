// Unit tests for inventory image upload validation and IndexedDB-free fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_IMAGE_BYTES } from "@/lib/food-image";
import { loadInventoryImageUrl, saveInventoryImage, validateInventoryImageFile } from "@/lib/inventory-image-storage";

test("accepts JPG, JPEG, PNG, and WebP within 4 MB", () => {
  for (const [name, type] of [
    ["a.jpg", "image/jpeg"],
    ["b.jpeg", "image/jpeg"],
    ["c.png", "image/png"],
    ["d.webp", "image/webp"],
  ]) {
    const file = new File([new Uint8Array([1, 2, 3])], name, { type });
    const res = validateInventoryImageFile(file);
    assert.equal(res.ok, true, `Expected ${name} to be accepted`);
  }
});

test("rejects unsupported file types, empty files, and oversized files", () => {
  assert.equal(validateInventoryImageFile(new File([new Uint8Array([1])], "doc.pdf", { type: "application/pdf" })).ok, false);
  assert.equal(validateInventoryImageFile(new File([], "empty.jpg", { type: "image/jpeg" })).ok, false);
  assert.equal(
    validateInventoryImageFile(new File([new Uint8Array(MAX_IMAGE_BYTES + 1)], "huge.png", { type: "image/png" })).ok,
    false,
  );
});

test("IndexedDB helpers fail gracefully in non-browser environment", async () => {
  const saved = await saveInventoryImage(new Blob([new Uint8Array([1, 2])]));
  assert.equal(saved, null);
  const loaded = await loadInventoryImageUrl("img-missing");
  assert.equal(loaded, null);
});
