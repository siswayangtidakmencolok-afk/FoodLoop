// Waste Insights: perhitungan deterministik murni dari data inventory. Tanpa AI.
import type { FoodCategory, FoodItem } from "@/lib/inventory";

/** Jendela "segera habis masa tersedianya": hari ini sampai N hari ke depan (inklusif). */
export const EXPIRING_SOON_DAYS = 3;

export type CategoryCount = { category: FoodCategory; count: number };
export type ExpiringItem = { item: FoodItem; daysLeft: number };
/** Jumlah per satuan. Satuan berbeda tidak pernah dijumlahkan bersama. */
export type UnitTotal = { unit: string; quantity: number; count: number };

export type InventoryInsights = {
  totalItems: number;
  byCategory: CategoryCount[];
  /** availableUntil antara hari ini dan +EXPIRING_SOON_DAYS, urut paling dekat. */
  expiringSoon: ExpiringItem[];
  /** availableUntil sebelum hari ini. */
  expired: FoodItem[];
  withoutDate: number;
  /** Ringkasan surplus berisiko (kedaluwarsa + segera habis), per satuan. */
  atRiskByUnit: UnitTotal[];
  /** Total seluruh kuantitas tercatat, per satuan. */
  quantityByUnit: UnitTotal[];
};

/** Tanggal kalender lokal perangkat dalam format YYYY-MM-DD. */
export function toLocalDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function dayNumber(dateOnly: string): number {
  const [y, m, d] = dateOnly.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** Selisih hari kalender `to - from` untuk dua tanggal YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round(dayNumber(to) - dayNumber(from));
}

/** Menghitung ringkasan insight. `today` berformat YYYY-MM-DD (tanggal lokal). */
export function computeInsights(items: FoodItem[], today: string): InventoryInsights {
  const categoryCounts = new Map<FoodCategory, number>();
  const expiringSoon: ExpiringItem[] = [];
  const expired: FoodItem[] = [];
  const atRisk = new Map<string, UnitTotal>();
  const allByUnit = new Map<string, UnitTotal>();
  let withoutDate = 0;

  for (const item of items) {
    categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1);
    addToUnit(allByUnit, item);

    if (!item.availableUntil) {
      withoutDate += 1;
      continue;
    }
    const daysLeft = daysBetween(today, item.availableUntil);
    if (daysLeft < 0) expired.push(item);
    else if (daysLeft <= EXPIRING_SOON_DAYS) expiringSoon.push({ item, daysLeft });
    else continue;

    addToUnit(atRisk, item);
  }

  return {
    totalItems: items.length,
    byCategory: [...categoryCounts]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    expiringSoon: expiringSoon.sort((a, b) => a.daysLeft - b.daysLeft),
    expired: expired.sort((a, b) => (a.availableUntil ?? "").localeCompare(b.availableUntil ?? "")),
    withoutDate,
    atRiskByUnit: sortedUnitTotals(atRisk),
    quantityByUnit: sortedUnitTotals(allByUnit),
  };
}

function addToUnit(totals: Map<string, UnitTotal>, item: FoodItem) {
  const total = totals.get(item.unit) ?? { unit: item.unit, quantity: 0, count: 0 };
  total.quantity += item.quantity;
  total.count += 1;
  totals.set(item.unit, total);
}

/** Pembulatan 3 desimal menghilangkan galat float (mis. 0.1 + 0.2). */
function sortedUnitTotals(totals: Map<string, UnitTotal>): UnitTotal[] {
  return [...totals.values()]
    .map((t) => ({ ...t, quantity: Math.round(t.quantity * 1000) / 1000 }))
    .sort((a, b) => a.unit.localeCompare(b.unit));
}
