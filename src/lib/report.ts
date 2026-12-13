// Reports: ringkasan keputusan yang disusun dengan aturan tetap dari Waste Insights. Tanpa AI, tanpa prediksi.
import { computeInsights, EXPIRING_SOON_DAYS, type InventoryInsights, type UnitTotal } from "@/lib/insights";
import { categoryLabel, formatDateOnly, type FoodItem } from "@/lib/inventory";

export type PriorityLevel = "lewat" | "hari-ini" | "segera" | "tanpa-tanggal";

export type PriorityItem = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  unit: string;
  level: PriorityLevel;
  /** Alasan dalam bahasa sederhana, diturunkan dari tanggal yang dicatat. */
  reason: string;
};

export type Recommendation = { title: string; why: string };

export type InventoryReport = {
  today: string;
  totalItems: number;
  quantityByUnit: UnitTotal[];
  categories: { label: string; count: number; percent: number }[];
  priorities: PriorityItem[];
  recommendations: Recommendation[];
  limitations: string[];
};

const LEVEL_ORDER: Record<PriorityLevel, number> = { lewat: 0, "hari-ini": 1, segera: 2, "tanpa-tanggal": 3 };

function fmtUnits(totals: UnitTotal[]): string {
  return totals.map((t) => `${t.quantity} ${t.unit}`).join(", ");
}

function priorities(insights: InventoryInsights, items: FoodItem[]): PriorityItem[] {
  const base = (item: FoodItem) => ({
    id: item.id, name: item.name, category: categoryLabel(item.category), quantity: item.quantity, unit: item.unit,
  });
  const list: PriorityItem[] = [
    ...insights.expired.map((item) => ({
      ...base(item), level: "lewat" as const,
      reason: `Batas tersedia yang dicatat (${formatDateOnly(item.availableUntil ?? "")}) sudah lewat. Periksa kondisinya sebelum memutuskan apa pun.`,
    })),
    ...insights.expiringSoon.map(({ item, daysLeft }) => ({
      ...base(item), level: daysLeft === 0 ? ("hari-ini" as const) : ("segera" as const),
      reason: daysLeft === 0
        ? "Batas tersedianya hari ini. Gunakan atau salurkan lebih dulu."
        : `Batas tersedianya ${daysLeft} hari lagi (${formatDateOnly(item.availableUntil ?? "")}).`,
    })),
    ...items.filter((i) => !i.availableUntil).map((item) => ({
      ...base(item), level: "tanpa-tanggal" as const,
      reason: "Tidak ada tanggal, jadi FoodLoop tidak dapat menilai urgensinya.",
    })),
  ];
  return list.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/** Rekomendasi berbasis aturan; setiap rekomendasi hanya muncul bila datanya mendukung. */
function recommendations(insights: InventoryInsights): Recommendation[] {
  const recs: Recommendation[] = [];
  if (insights.expired.length > 0)
    recs.push({
      title: `Periksa ${insights.expired.length} item yang batas tersedianya sudah lewat`,
      why: "Tanggal yang lewat tidak selalu berarti makanan rusak, tetapi juga tidak menjamin aman. Periksa kondisi fisik dan penyimpanannya; bila ragu, jangan dikonsumsi atau disalurkan.",
    });
  if (insights.expiringSoon.length > 0)
    recs.push({
      title: `Prioritaskan ${insights.expiringSoon.length} item yang batas tersedianya dalam ${EXPIRING_SOON_DAYS} hari`,
      why: `Item ini paling dekat dengan batas tersedianya (total ${fmtUnits(insights.atRiskByUnit)} termasuk yang sudah lewat). Gunakan lebih dulu, olah, atau salurkan.`,
    });
  if (insights.expiringSoon.length + insights.expired.length > 0)
    recs.push({
      title: "Pertimbangkan redistribusi makanan yang masih layak",
      why: "Makanan yang masih layak setelah pemeriksaan keamanan dapat dibagikan, misalnya kepada komunitas, dengan mengikuti ketentuan setempat.",
    });
  const top = insights.byCategory[0];
  if (top && insights.totalItems >= 3 && top.count / insights.totalItems >= 0.5)
    recs.push({
      title: `Evaluasi jumlah pembelian kategori ${categoryLabel(top.category)}`,
      why: `${top.count} dari ${insights.totalItems} item yang tercatat berasal dari kategori ini. Bila sering tersisa, pertimbangkan membeli atau memproduksi lebih sedikit.`,
    });
  if (insights.withoutDate > 0)
    recs.push({
      title: `Lengkapi tanggal untuk ${insights.withoutDate} item`,
      why: "Tanpa tanggal, item tidak dapat diprioritaskan dan tidak muncul sebagai item berisiko.",
    });
  recs.push({
    title: "Catat persediaan secara rutin",
    why: "Laporan ini hanya potret hari ini. Pencatatan berulang diperlukan untuk melihat apakah surplus bertambah atau berkurang.",
  });
  return recs;
}

export const REPORT_LIMITATIONS = [
  "Laporan ini adalah potret data saat ini, bukan tren atau prediksi. FoodLoop belum menyimpan riwayat.",
  "Semua angka berasal dari data yang Anda catat sendiri di perangkat ini; kesalahan pencatatan ikut terbawa.",
  "\"Batas tersedia\" adalah tanggal yang Anda catat, bukan tanggal kedaluwarsa resmi atau jaminan keamanan pangan.",
  "Jumlah dengan satuan berbeda (mis. kg dan porsi) tidak dijumlahkan karena tidak dapat dibandingkan langsung.",
  "Laporan ini tidak mengukur dampak pengurangan limbah atau emisi.",
];

export function buildReport(items: FoodItem[], today: string): InventoryReport {
  const insights = computeInsights(items, today);
  return {
    today,
    totalItems: insights.totalItems,
    quantityByUnit: insights.quantityByUnit,
    categories: insights.byCategory.map((c) => ({
      label: categoryLabel(c.category), count: c.count, percent: Math.round((c.count / insights.totalItems) * 100),
    })),
    priorities: priorities(insights, items),
    recommendations: insights.totalItems === 0 ? [] : recommendations(insights),
    limitations: REPORT_LIMITATIONS,
  };
}
