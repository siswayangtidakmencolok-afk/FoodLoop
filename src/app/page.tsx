import { PageHeader } from "@/components/page-header";
import { DashboardView } from "@/components/dashboard-view";
export default function DashboardPage() {
  return <div className="mx-auto max-w-6xl"><PageHeader title="Dashboard" eyebrow="GOOD FOOD, SMARTER CHOICES" description="Pusat kendali persediaan dan pencegahan food waste Anda." /><DashboardView /></div>;
}