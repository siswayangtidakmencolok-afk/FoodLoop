import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ReportView } from "@/components/reports/report-view";
export const metadata: Metadata = { title: "Reports" };
export default function ReportsPage() {
  return <div className="mx-auto max-w-5xl"><PageHeader title="Reports" eyebrow="DECISION SUPPORT" description="Ringkasan sederhana untuk memutuskan apa yang perlu ditindaklanjuti lebih dulu, beserta alasannya." /><ReportView /></div>;
}
