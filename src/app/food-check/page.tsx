import type { Metadata } from "next";
import { FoodImageCheck } from "@/components/food-image/food-image-check";
import { PageHeader } from "@/components/page-header";
export const metadata: Metadata = { title: "Cek Foto Makanan" };
export default function FoodCheckPage() {
  return <div className="mx-auto max-w-5xl"><PageHeader title="Cek Foto Makanan" eyebrow="FOOD IMAGE CHECK" description="Unggah foto untuk mendapatkan penjelasan sederhana tentang kondisi makanan yang terlihat. Hasilnya membantu memutuskan pemeriksaan lanjutan, bukan memastikan makanan aman." /><FoodImageCheck /></div>;
}
