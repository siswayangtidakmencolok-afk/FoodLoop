import type { Metadata } from "next";
import { FoodImageCheck } from "@/components/food-image/food-image-check";
export const metadata: Metadata = { title: "Cek Foto Makanan" };
export default function FoodCheckPage() {
  return (
    <div className="mx-auto max-w-[1200px]">
      <header className="mb-6 flex flex-col gap-3 border-b border-[var(--line)] pb-5 lg:mb-7 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <div className="max-w-xl">
          <h1 className="page-title">Food Check</h1>
          <p className="page-description">Pahami kondisi yang terlihat dari buah dan sayur Anda. Hasilnya membantu memutuskan pemeriksaan lanjutan, bukan memastikan makanan aman.</p>
        </div>
        <p className="max-w-md text-sm leading-6 text-[var(--muted)] lg:text-right">
          Analisis visual hanya perkiraan berdasarkan tampilan permukaan, bukan uji keamanan pangan. Bakteri dan toksin tidak dapat dideteksi dari foto.
        </p>
      </header>
      <FoodImageCheck />
    </div>
  );
}
