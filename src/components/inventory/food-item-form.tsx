"use client";
import { useId, useState, type FormEvent } from "react";
import { FOOD_CATEGORIES, FOOD_UNITS, toFormValues, validateFoodInput, type FoodFormErrors, type FoodFormValues, type FoodItem, type FoodItemInput } from "@/lib/inventory";
type FoodItemFormProps = { item?: FoodItem; onSubmit: (input: FoodItemInput) => void; onCancel?: () => void };
function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return <p id={id} className="mt-1.5 text-xs font-medium text-red-700">{message}</p>;
}
export function FoodItemForm({ item, onSubmit, onCancel }: FoodItemFormProps) {
  // Prefix unik per form: form tambah dan form edit bisa tampil bersamaan, jadi id tidak boleh bentrok.
  const uid = useId();
  const fid = (name: string) => `${uid}food-${name}`;
  const [values, setValues] = useState<FoodFormValues>(() => toFormValues(item));
  const [errors, setErrors] = useState<FoodFormErrors>({});
  const isEdit = Boolean(item);
  function update(field: keyof FoodFormValues, value: string) { setValues((prev) => ({ ...prev, [field]: value })); }
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateFoodInput(values);
    if (!result.ok) { setErrors(result.errors); return; }
    setErrors({}); onSubmit(result.value); if (!isEdit) setValues(toFormValues());
  }
  const fieldProps = (field: keyof FoodFormValues) => ({ id: fid(field), value: values[field], "aria-invalid": Boolean(errors[field]), "aria-describedby": errors[field] ? fid(`${field}-error`) : undefined });
  return <form onSubmit={handleSubmit} noValidate className="surface-card">
    <div className="mb-5 flex items-start justify-between gap-3"><div><p className="page-eyebrow">{isEdit ? "UPDATE STOCK" : "NEW ENTRY"}</p><h2 className="text-lg font-bold tracking-tight">{isEdit ? "Edit makanan" : "Tambah makanan"}</h2><p className="mt-1 text-sm text-[var(--muted)]">Catat jumlah dan masa ketersediaan bahan makanan.</p></div><span className="hidden size-10 place-items-center rounded-xl bg-[var(--accent-soft)] text-xl sm:grid" aria-hidden="true">＋</span></div>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block text-sm font-semibold sm:col-span-2" htmlFor={fid("name")}>Nama makanan<input {...fieldProps("name")} type="text" maxLength={80} placeholder="Contoh: Tomat segar" className="field-control" onChange={(e) => update("name", e.target.value)} /><FieldError id={fid("name-error")} message={errors.name} /></label>
      <label className="block text-sm font-semibold" htmlFor={fid("category")}>Kategori<select {...fieldProps("category")} className="field-control" onChange={(e) => update("category", e.target.value)}><option value="">Pilih kategori</option>{FOOD_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select><FieldError id={fid("category-error")} message={errors.category} /></label>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-sm font-semibold" htmlFor={fid("quantity")}>Jumlah<input {...fieldProps("quantity")} type="number" inputMode="decimal" min="0" step="any" placeholder="0" className="field-control" onChange={(e) => update("quantity", e.target.value)} /><FieldError id={fid("quantity-error")} message={errors.quantity} /></label>
        <label className="block text-sm font-semibold" htmlFor={fid("unit")}>Satuan<select {...fieldProps("unit")} className="field-control" onChange={(e) => update("unit", e.target.value)}><option value="">Pilih</option>{FOOD_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</select><FieldError id={fid("unit-error")} message={errors.unit} /></label>
      </div>
      <label className="block text-sm font-semibold" htmlFor={fid("availableUntil")}>Tersedia sampai <span className="font-normal text-[var(--muted)]">(opsional)</span><input {...fieldProps("availableUntil")} type="date" className="field-control" onChange={(e) => update("availableUntil", e.target.value)} /><FieldError id={fid("availableUntil-error")} message={errors.availableUntil} /></label>
    </div>
    <div className="mt-5 flex flex-wrap gap-2"><button type="submit" className="button-primary">{isEdit ? "Simpan perubahan" : "Tambah ke inventory"}</button>{onCancel && <button type="button" onClick={onCancel} className="button-secondary">Batal</button>}</div>
  </form>;
}