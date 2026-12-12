import type { Metadata } from "next";
import { AssistantWorkspace } from "@/components/assistant/assistant-workspace";
export const metadata: Metadata = { title: "AI Assistant" };
export default function AssistantPage() {
  return <div className="mx-auto max-w-6xl"><AssistantWorkspace /></div>;
}
