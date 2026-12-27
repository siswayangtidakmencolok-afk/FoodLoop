"use client";
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  FOOD_CATEGORIES,
  FOOD_UNITS,
  toFormValues,
  validateFoodInput,
  type FoodFormErrors,
  type FoodFormValues,
  type FoodItem,
  type FoodItemInput,
} from "@/lib/inventory";
import {
  ACCEPTED_IMAGE_EXTENSIONS,
  loadInventoryImageUrl,
  saveInventoryImage,
  validateInventoryImageFile,
} from "@/lib/inventory-image-storage";

type Props = {
  item?: FoodItem;
  onSubmit: (input: FoodItemInput) => void;
  onCancel?: () => void;
};

export function FoodItemForm({ item, onSubmit, onCancel }: Props) {
  const isEdit = Boolean(item);
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);

  const [values, setValues] = useState<FoodFormValues>(() => toFormValues(item));
  const [errors, setErrors] = useState<FoodFormErrors>({});
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeExistingImage, setRemoveExistingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let loadedUrl: string | null = null;
    if (item?.imageId) {
      loadInventoryImageUrl(item.imageId).then((url) => {
        if (!active) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        loadedUrl = url;
        setPreviewUrl(url);
      });
    }
    return () => {
      active = false;
      if (loadedUrl) URL.revokeObjectURL(loadedUrl);
    };
  }, [item?.imageId]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;
    const checked = validateInventoryImageFile(file);
    if (!checked.ok) {
      setImageError(checked.error);
      return;
    }
    setImageError(null);
    setRemoveExistingImage(false);
    setPendingFile(checked.file);
    setPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(checked.file);
    });
  }

  function handleRemoveImage() {
    setPendingFile(null);
    setPreviewUrl(null);
    setRemoveExistingImage(true);
    setImageError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSavedNotice(null);
    const result = validateFoodInput(values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }

    setSaving(true);
    let imageId = removeExistingImage ? undefined : item?.imageId;
    if (pendingFile) {
      const savedId = await saveInventoryImage(pendingFile, item?.imageId);
      if (!savedId) {
        setSaving(false);
        setImageError("Foto gagal disimpan di browser (IndexedDB tidak tersedia). Item belum disimpan.");
        return;
      }
      imageId = savedId;
    }

    setErrors({});
    onSubmit({ ...result.value, ...(imageId ? { imageId } : {}) });
    setSaving(false);
    if (!isEdit) {
      setValues(toFormValues());
      setPendingFile(null);
      setPreviewUrl(null);
      setRemoveExistingImage(false);
      setSavedNotice("Item berhasil ditambahkan ke Inventory.");
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-2xl border border-[#E2D7CA] bg-white p-5 sm:p-6"
      noValidate
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">
            {isEdit ? "EDIT ITEM" : "TAMBAH STOK"}
          </p>
          <h2 className="mt-0.5 text-lg font-bold text-[#241B15]">
            {isEdit ? `Edit "${item?.name}"` : "Catat makanan baru"}
          </h2>
        </div>
        {isEdit && onCancel && (
          <button type="button" onClick={onCancel} className="button-secondary">
            Batal
          </button>
        )}
      </div>

      {savedNotice && (
        <p role="status" className="mt-3 rounded-xl border border-[#E2EDE5] bg-[#E2EDE5] px-3.5 py-2.5 text-sm font-medium text-[#213B28]">
          {savedNotice}
        </p>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block text-sm font-medium text-[#241B15] sm:col-span-2" htmlFor={`${uid}-name`}>
          Nama makanan
          <input
            id={`${uid}-name`}
            type="text"
            value={values.name}
            onChange={(e) => setValues({ ...values, name: e.target.value })}
            placeholder="Contoh: Pisang Cavendish"
            className="field-control"
          />
          {errors.name && <span className="mt-1 block text-xs text-[#A84D35]">{errors.name}</span>}
        </label>

        <label className="block text-sm font-medium text-[#241B15]" htmlFor={`${uid}-category`}>
          Kategori
          <select
            id={`${uid}-category`}
            value={values.category}
            onChange={(e) => setValues({ ...values, category: e.target.value })}
            className="field-control"
          >
            {FOOD_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          {errors.category && <span className="mt-1 block text-xs text-[#A84D35]">{errors.category}</span>}
        </label>

        <label className="block text-sm font-medium text-[#241B15]" htmlFor={`${uid}-date`}>
          Tanggal tersedia sampai (opsional)
          <input
            id={`${uid}-date`}
            type="date"
            value={values.availableUntil}
            onChange={(e) => setValues({ ...values, availableUntil: e.target.value })}
            className="field-control"
          />
          {errors.availableUntil && <span className="mt-1 block text-xs text-[#A84D35]">{errors.availableUntil}</span>}
        </label>

        <label className="block text-sm font-medium text-[#241B15]" htmlFor={`${uid}-qty`}>
          Jumlah
          <input
            id={`${uid}-qty`}
            type="number"
            min="0.01"
            step="any"
            value={values.quantity}
            onChange={(e) => setValues({ ...values, quantity: e.target.value })}
            className="field-control"
          />
          {errors.quantity && <span className="mt-1 block text-xs text-[#A84D35]">{errors.quantity}</span>}
        </label>

        <label className="block text-sm font-medium text-[#241B15]" htmlFor={`${uid}-unit`}>
          Satuan
          <select
            id={`${uid}-unit`}
            value={values.unit}
            onChange={(e) => setValues({ ...values, unit: e.target.value })}
            className="field-control"
          >
            {FOOD_UNITS.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
          {errors.unit && <span className="mt-1 block text-xs text-[#A84D35]">{errors.unit}</span>}
        </label>

        <div className="sm:col-span-2">
          <span className="block text-sm font-medium text-[#241B15]">Foto makanan (opsional, maks 4 MB)</span>
          <input
            ref={fileRef}
            id={`${uid}-photo`}
            type="file"
            accept={ACCEPTED_IMAGE_EXTENSIONS.join(",")}
            className="sr-only"
            onChange={handleFileChange}
          />
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            {previewUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal
              <img src={previewUrl} alt="Pratinjau foto makanan" className="size-12 rounded-xl border border-[#E2D7CA] object-cover" />
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="button-secondary"
            >
              {previewUrl ? "Ganti foto" : "Pilih foto (JPG/PNG/WebP)"}
            </button>
            {previewUrl && (
              <button type="button" onClick={handleRemoveImage} className="button-secondary text-[#A84D35]">
                Hapus foto
              </button>
            )}
          </div>
          {imageError && <span className="mt-1 block text-xs text-[#A84D35]">{imageError}</span>}
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-[#5C3A21] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#3D2411] disabled:opacity-60"
        >
          {saving ? "Menyimpan…" : isEdit ? "Simpan perubahan" : "Tambah ke Inventory"}
        </button>
      </div>
    </form>
  );
}
