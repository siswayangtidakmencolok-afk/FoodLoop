import type { Metadata } from "next";
import { SurplusExplainer } from "@/components/assistant/surplus-explainer";
import { PageHeader } from "@/components/page-header";
export const metadata: Metadata = { title: "AI Assistant" };
export default function AssistantPage() {
  return <div className="mx-auto max-w-5xl"><PageHeader title="AI Assistant" eyebrow="FOODLOOP INTELLIGENCE" description="Ubah ringkasan persediaan menjadi penjelasan dan saran yang mudah dipahami." /><SurplusExplainer /></div>;
}