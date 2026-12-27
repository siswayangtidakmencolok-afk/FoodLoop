// Penyimpanan gambar Inventory berbasis IndexedDB lokal (terpisah dari LocalStorage agar tidak membebani kuota 5 MB).
import { ACCEPTED_TYPES, MAX_IMAGE_BYTES } from "@/lib/food-image";
import { generateId } from "@/lib/inventory";

const DB_NAME = "foodloop.inventory.images.v1";
const STORE_NAME = "images";
const DB_VERSION = 1;

export const ACCEPTED_IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"] as const;

export type ImageUploadValidation =
  | { ok: true; file: File }
  | { ok: false; error: string };

export function validateInventoryImageFile(file: File): ImageUploadValidation {
  const mime = (file.type || "").toLowerCase();
  const name = (file.name || "").toLowerCase();
  const validMime = (ACCEPTED_TYPES as readonly string[]).includes(mime);
  const validExt = ACCEPTED_IMAGE_EXTENSIONS.some((ext) => name.endsWith(ext));

  if (!validMime && !validExt) {
    return { ok: false, error: "Format foto harus JPG, JPEG, PNG, atau WebP." };
  }
  if (file.size === 0) {
    return { ok: false, error: "File foto kosong." };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: "Ukuran foto maksimal 4 MB." };
  }
  return { ok: true, file };
}

function openImageDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB tidak tersedia."));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Gagal membuka IndexedDB."));
  });
}

export async function saveInventoryImage(file: Blob, existingId?: string): Promise<string | null> {
  const imageId = existingId || `img-${generateId()}`;
  try {
    const db = await openImageDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(file, imageId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return imageId;
  } catch {
    return null;
  }
}

export async function loadInventoryImageUrl(imageId: string): Promise<string | null> {
  try {
    const db = await openImageDb();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(imageId);
      req.onsuccess = () => resolve(req.result as Blob | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!blob) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

export async function deleteInventoryImage(imageId: string): Promise<void> {
  try {
    const db = await openImageDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(imageId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}
