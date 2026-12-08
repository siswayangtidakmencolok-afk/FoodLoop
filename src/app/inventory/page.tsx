import type { Metadata } from "next";
import { InventoryManager } from "@/components/inventory/inventory-manager";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <div className="max-w-4xl">
      <PageHeader title="Inventory" description="Catat dan kelola persediaan makanan." />
      <InventoryManager />
    </div>
  );
}
