import type { Metadata } from "next";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Inventory" description="Catat dan kelola persediaan makanan." />
      <EmptyState title="Belum ada data makanan" message="Fitur pencatatan persediaan belum tersedia. Halaman ini akan diisi pada fase Inventory Foundation." />
    </div>
  );
}
