import type { Metadata } from "next";
import { SurplusExplainer } from "@/components/assistant/surplus-explainer";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "AI Assistant" };

export default function AssistantPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="AI Assistant" description="Bantuan memahami data persediaan Anda." />
      <SurplusExplainer />
    </div>
  );
}
