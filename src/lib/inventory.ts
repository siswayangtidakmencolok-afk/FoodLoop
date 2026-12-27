// Inventory domain: types, validation, and pure helpers. No React, no storage.

export const FOOD_CATEGORIES = [
  { value: "sayur-buah", label: "Sayur & Buah" },
  { value: "daging-ikan", label: "Daging & Ikan" },
  { value: "susu-telur", label: "Susu & Telur" },
  { value: "roti-serealia", label: "Roti & Serealia" },
  { value: "makanan-siap", label: "Makanan Siap Saji" },
  { value: "minuman", label: "Minuman" },
  { value: "lainnya", label: "Lainnya" },
] as const;

export type FoodCategory = (typeof FOOD_CATEGORIES)[number]["value"];

export const FOOD_UNITS = ["pcs", "porsi", "bungkus", "kg", "gram", "liter", "ml"] as const;

export type FoodItem = {
  id: string;
  name: string;
  category: FoodCategory;
  quantity: number;
  unit: string;
  /** Tanggal saja, format "YYYY-MM-DD" (tanpa zona waktu). */
  availableUntil?: string;
  /** ID gambar opsional yang disimpan di IndexedDB lokal. */
  imageId?: string;
  /** Waktu ISO 8601, diisi sekali saat item dibuat. */
  createdAt: string;
};

export type FoodItemInput = Omit<FoodItem, "id" | "createdAt">;

/** Nilai mentah dari formulir (semua string). */
export type FoodFormValues = {
  name: string;
  category: string;
  quantity: string;
  unit: string;
  availableUntil: string;
};

export type FoodFormErrors = Partial<Record<keyof FoodFormValues, string>>;

export type ValidationResult =
  | { ok: true; value: FoodItemInput }
  | { ok: false; errors: FoodFormErrors };

const NAME_MAX = 80;

export function isFoodCategory(value: unknown): value is FoodCategory {
  return FOOD_CATEGORIES.some((c) => c.value === value);
}

export function categoryLabel(value: FoodCategory): string {
  return FOOD_CATEGORIES.find((c) => c.value === value)?.label ?? value;
}

/** Benar jika `value` adalah tanggal kalender nyata berformat YYYY-MM-DD. */
export function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Menampilkan tanggal YYYY-MM-DD tanpa pergeseran zona waktu, mis. "9 Des 2026". */
export function formatDateOnly(value: string): string {
  if (!isValidDateOnly(value)) return value;
  const [y, m, d] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function validateFoodInput(values: FoodFormValues): ValidationResult {
  const errors: FoodFormErrors = {};
  const name = values.name.trim();
  const unit = values.unit.trim();
  const quantityText = values.quantity.trim();
  const quantity = Number(quantityText);
  const availableUntil = values.availableUntil.trim();

  if (!name) errors.name = "Nama makanan wajib diisi.";
  else if (name.length > NAME_MAX) errors.name = `Nama maksimal ${NAME_MAX} karakter.`;

  if (!isFoodCategory(values.category)) errors.category = "Pilih kategori.";

  if (!quantityText) errors.quantity = "Jumlah wajib diisi.";
  else if (!Number.isFinite(quantity)) errors.quantity = "Jumlah harus berupa angka.";
  else if (quantity <= 0) errors.quantity = "Jumlah harus lebih besar dari 0.";

  if (!unit) errors.unit = "Pilih satuan.";

  if (availableUntil && !isValidDateOnly(availableUntil)) {
    errors.availableUntil = "Tanggal tidak valid.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const value: FoodItemInput = {
    name,
    category: values.category as FoodCategory,
    quantity,
    unit,
  };
  if (availableUntil) value.availableUntil = availableUntil;
  return { ok: true, value };
}

export function toFormValues(item?: FoodItem): FoodFormValues {
  return {
    name: item?.name ?? "",
    category: item?.category ?? "",
    quantity: item ? String(item.quantity) : "",
    unit: item?.unit ?? "",
    availableUntil: item?.availableUntil ?? "",
  };
}

function fallbackId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function generateId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : fallbackId();
}

function cleanInput(input: FoodItemInput): FoodItemInput {
  const { availableUntil, imageId, ...rest } = input;
  return {
    ...rest,
    ...(availableUntil ? { availableUntil } : {}),
    ...(imageId ? { imageId } : {}),
  };
}

export function createFoodItem(
  input: FoodItemInput,
  now: Date = new Date(),
  makeId: () => string = generateId,
): FoodItem {
  return { id: makeId(), ...cleanInput(input), createdAt: now.toISOString() };
}

/** Mengganti field yang dapat diedit; `id` dan `createdAt` tetap. */
export function updateFoodItem(item: FoodItem, input: FoodItemInput): FoodItem {
  return { id: item.id, ...cleanInput(input), createdAt: item.createdAt };
}

export function filterByCategory(items: FoodItem[], category: FoodCategory | "all"): FoodItem[] {
  return category === "all" ? items : items.filter((item) => item.category === category);
}

function isStoredFoodItem(value: unknown): value is FoodItem {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    v.id.length > 0 &&
    typeof v.name === "string" &&
    v.name.trim().length > 0 &&
    isFoodCategory(v.category) &&
    typeof v.quantity === "number" &&
    Number.isFinite(v.quantity) &&
    v.quantity > 0 &&
    typeof v.unit === "string" &&
    v.unit.trim().length > 0 &&
    (v.availableUntil === undefined ||
      (typeof v.availableUntil === "string" && isValidDateOnly(v.availableUntil))) &&
    (v.imageId === undefined || (typeof v.imageId === "string" && v.imageId.length > 0)) &&
    typeof v.createdAt === "string" &&
    !Number.isNaN(Date.parse(v.createdAt))
  );
}

/** Mengambil hanya item yang valid dari data tersimpan yang tidak dipercaya. */
export function parseStoredItems(data: unknown): FoodItem[] {
  if (!Array.isArray(data)) return [];
  return data.filter(isStoredFoodItem);
}

export type InventoryItemStatus = "expired" | "soon" | "ok" | "no-date";
export type InventoryStatusFilter = "all" | InventoryItemStatus;
export type InventorySortOrder = "newest" | "date-asc" | "date-desc";

export function getInventoryItemStatus(item: FoodItem, today: string, soonDays = 3): InventoryItemStatus {
  if (!item.availableUntil) return "no-date";
  if (item.availableUntil < today) return "expired";
  // Compare YYYY-MM-DD lexicographically or via UTC day diff
  const [ty, tm, td] = today.split("-").map(Number);
  const [iy, im, id] = item.availableUntil.split("-").map(Number);
  const diffDays = Math.round((Date.UTC(iy, im - 1, id) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
  return diffDays <= soonDays ? "soon" : "ok";
}

export function filterByStatus(
  items: FoodItem[],
  status: InventoryStatusFilter,
  today: string,
): FoodItem[] {
  return status === "all" ? items : items.filter((item) => getInventoryItemStatus(item, today) === status);
}

export function sortInventoryItems(items: FoodItem[], sort: InventorySortOrder): FoodItem[] {
  const copy = [...items];
  if (sort === "newest") {
    return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  return copy.sort((a, b) => {
    if (!a.availableUntil && !b.availableUntil) return b.createdAt.localeCompare(a.createdAt);
    if (!a.availableUntil) return 1;
    if (!b.availableUntil) return -1;
    return sort === "date-asc"
      ? a.availableUntil.localeCompare(b.availableUntil)
      : b.availableUntil.localeCompare(a.availableUntil);
  });
}
