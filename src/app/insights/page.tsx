import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Waste Insights" };

export default function InsightsPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Waste Insights" description="Ringkasan potensi surplus dan makanan mendekati kedaluwarsa." />
      <EmptyState title="Belum ada insight" message="Insight dihitung dari data persediaan. Karena belum ada data, belum ada ringkasan yang bisa ditampilkan." />
    </div>
  );
}
