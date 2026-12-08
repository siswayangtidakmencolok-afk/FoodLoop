// Satu-satunya modul yang menyentuh LocalStorage untuk inventory.
import { parseStoredItems, type FoodItem } from "@/lib/inventory";

const STORAGE_KEY = "foodloop.inventory.v1";

export type LoadResult = { ok: true; items: FoodItem[] } | { ok: false };

function getStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    // Akses localStorage dapat melempar error (mis. diblokir oleh pengaturan privasi).
    return null;
  }
}

/** Membaca item tersimpan. `ok: false` berarti penyimpanan tidak tersedia atau rusak. */
export function loadInventory(): LoadResult {
  const storage = getStorage();
  if (!storage) return { ok: false };
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return { ok: true, items: [] };
    return { ok: true, items: parseStoredItems(JSON.parse(raw)) };
  } catch {
    return { ok: false };
  }
}

/** Menyimpan seluruh daftar. Mengembalikan `false` jika gagal (mis. kuota penuh). */
export function saveInventory(items: FoodItem[]): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}
