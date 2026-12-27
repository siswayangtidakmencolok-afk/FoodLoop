"use client";
import { useEffect, useState } from "react";
import type { FoodCategory } from "@/lib/inventory";
import { loadInventoryImageUrl } from "@/lib/inventory-image-storage";

const CATEGORY_EMOJI: Record<FoodCategory, string> = {
  "sayur-buah": "🥬",
  "daging-ikan": "🐟",
  "susu-telur": "🥛",
  "roti-serealia": "🍞",
  "makanan-siap": "🍱",
  "minuman": "🥤",
  "lainnya": "📦",
};

export function InventoryItemThumb({
  imageId,
  category,
  alt,
  sizeClass = "size-14",
}: {
  imageId?: string;
  category: FoodCategory;
  alt: string;
  sizeClass?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (!imageId) return;
    loadInventoryImageUrl(imageId).then((loaded) => {
      if (!active) {
        if (loaded) URL.revokeObjectURL(loaded);
        return;
      }
      objectUrl = loaded;
      setUrl(loaded);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [imageId]);

  const effectiveUrl = imageId ? url : null;
  if (effectiveUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- blob URL lokal dari IndexedDB
      <img
        src={effectiveUrl}
        alt={alt}
        className={`${sizeClass} shrink-0 rounded-xl border border-[#E2D7CA] object-cover`}
      />
    );
  }

  return (
    <span
      className={`${sizeClass} grid shrink-0 place-items-center rounded-xl border border-[#E2D7CA] bg-[#F5EFE6] text-xl`}
      aria-hidden="true"
    >
      {CATEGORY_EMOJI[category]}
    </span>
  );
}
