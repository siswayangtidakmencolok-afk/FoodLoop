// View-model Dashboard: pemetaan murni dari data Inventory ke struktur tampilan.
// Semua angka berasal dari computeInsights/buildReport (deterministik); tidak ada
// data demo, tren buatan, atau klaim pengurangan limbah yang tidak terukur.
import { computeInsights, daysBetween, EXPIRING_SOON_DAYS, type UnitTotal } from "@/lib/insights";
import { buildReport, type PriorityLevel } from "@/lib/report";
import { categoryLabel, type FoodItem } from "@/lib/inventory";

export const DASHBOARD_RECENT_LIMIT = 5;
export const DASHBOARD_PRIORITY_LIMIT = 3;

/** Level status baris item, diturunkan dari batas tersedia yang dicatat pengguna. */
export type DashboardItemLevel = PriorityLevel | "jauh";

export type DashboardRecentRow = {
  id: string;
  name: string;
  categoryLabel: string;
  quantityText: string;
  windowLabel: string;
  level: DashboardItemLevel;
};

export type DashboardPriorityCard = {
  id: string;
  name: string;
  reason: string;
  level: PriorityLevel;
};

export type DashboardMetrics = {
  totalItems: number;
  expiringSoon: number;
  expired: number;
  withoutDate: number;
  categoryCount: number;
};

export type DashboardCategoryBar = { label: string; count: number; percent: number };

export type DashboardViewData = {
  metrics: DashboardMetrics;
  recentRows: DashboardRecentRow[];
  priorityCards: DashboardPriorityCard[];
  categories: DashboardCategoryBar[];
  atRiskByUnit: UnitTotal[];
  /** Catatan pola satu kalimat; hanya pernyataan yang bisa diturunkan dari data hari ini. */
  riskPatternNote: string;
};

/** Label jendela waktu untuk satu item, dari selisih hari terhadap `today`. */
export function windowLabelFor(item: FoodItem, today: string): { label: string; level: DashboardItemLevel } {
  if (!item.availableUntil) return { label: "Tanpa tanggal", level: "tanpa-tanggal" };
  const daysLeft = daysBetween(today, item.availableUntil);
  if (daysLeft < 0) return { label: `Lewat ${Math.abs(daysLeft)} hari`, level: "lewat" };
  if (daysLeft === 0) return { label: "Batas hari ini", level: "hari-ini" };
  if (daysLeft <= EXPIRING_SOON_DAYS) return { label: `${daysLeft} hari lagi`, level: "segera" };
  return { label: `${daysLeft} hari lagi`, level: "jauh" };
}

function recentRows(items: FoodItem[], today: string): DashboardRecentRow[] {
  return [...items]
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
    .slice(0, DASHBOARD_RECENT_LIMIT)
    .map((item) => {
      const { label, level } = windowLabelFor(item, today);
      return {
        id: item.id,
        name: item.name,
        categoryLabel: categoryLabel(item.category),
        quantityText: `${item.quantity} ${item.unit}`,
        windowLabel: label,
        level,
      };
    });
}

function priorityCards(items: FoodItem[], today: string): DashboardPriorityCard[] {
  const report = buildReport(items, today);
  return report.priorities
    .slice(0, DASHBOARD_PRIORITY_LIMIT)
    .map((p) => ({ id: p.id, name: p.name, reason: p.reason, level: p.level }));
}

export function buildDashboardView(items: FoodItem[], today: string): DashboardViewData {
  const insights = computeInsights(items, today);
  const report = buildReport(items, today);
  const metrics: DashboardMetrics = {
    totalItems: insights.totalItems,
    expiringSoon: insights.expiringSoon.length,
    expired: insights.expired.length,
    withoutDate: insights.withoutDate,
    categoryCount: insights.byCategory.length,
  };

  const riskPatternNote = metrics.expired > 0
    ? `${metrics.expired} item sudah melewati batas tersedia yang dicatat. Periksa kondisi fisik sebelum memutuskan untuk menggunakan atau membuangnya.`
    : metrics.expiringSoon > 0
      ? `${metrics.expiringSoon} item mencapai batas tersedianya dalam ${EXPIRING_SOON_DAYS} hari. Gunakan atau olah lebih dulu setelah pemeriksaan fisik.`
      : "Belum ada item di dalam jendela risiko 3 hari. Angka ini akan berubah begitu Anda menambahkan item dengan tanggal.";

  return {
    metrics,
    recentRows: recentRows(items, today),
    priorityCards: priorityCards(items, today),
    categories: report.categories,
    atRiskByUnit: insights.atRiskByUnit,
    riskPatternNote,
  };
}
