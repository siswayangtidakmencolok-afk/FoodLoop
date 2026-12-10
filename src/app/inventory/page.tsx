import type { Metadata } from "next";
import { InventoryManager } from "@/components/inventory/inventory-manager";
import { PageHeader } from "@/components/page-header";
export const metadata: Metadata = { title: "Inventory" };
export default function InventoryPage() {
  return <div className="mx-auto max-w-5xl"><PageHeader title="Inventory" eyebrow="INVENTORY MANAGEMENT" description="Kelola stok bahan makanan dalam satu tempat. Catat jumlah, kategori, dan tanggal ketersediaannya." /><InventoryManager /></div>;
}