import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "AI Assistant" };

export default function AssistantPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="AI Assistant" description="Bantuan memahami data persediaan Anda." />
      <EmptyState title="AI Assistant belum aktif" message="Asisten hanya akan menganalisis data persediaan yang Anda catat. Fitur ini belum diimplementasikan." />
    </div>
  );
}
