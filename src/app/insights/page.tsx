import type { Metadata } from "next";
import { InsightsView } from "@/components/insights/insights-view";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Waste Insights" };

export default function InsightsPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Waste Insights" description="Ringkasan potensi surplus dan makanan mendekati kedaluwarsa." />
      <InsightsView />
    </div>
  );
}
