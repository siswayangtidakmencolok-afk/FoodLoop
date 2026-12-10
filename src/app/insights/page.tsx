import type { Metadata } from "next";
import { InsightsView } from "@/components/insights/insights-view";
import { PageHeader } from "@/components/page-header";
export const metadata: Metadata = { title: "Waste Insights" };
export default function InsightsPage() {
  return <div className="mx-auto max-w-5xl"><PageHeader title="Waste Insights" eyebrow="WASTE INTELLIGENCE" description="Pahami item yang perlu diprioritaskan berdasarkan tanggal ketersediaan dan jumlah stok." /><InsightsView /></div>;
}