"use client";

import { useState, type FormEvent } from "react";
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

type FoodItemFormProps = {
  /** Item yang diedit; kosong berarti menambah item baru. */
  item?: FoodItem;
  onSubmit: (input: FoodItemInput) => void;
  onCancel?: () => void;
};

const inputClass =
  "mt-1 block w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none dark:border-zinc-700";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-1 text-xs text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}

export function FoodItemForm({ item, onSubmit, onCancel }: FoodItemFormProps) {
  const [values, setValues] = useState<FoodFormValues>(() => toFormValues(item));
  const [errors, setErrors] = useState<FoodFormErrors>({});
  const isEdit = Boolean(item);

  function update(field: keyof FoodFormValues, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = validateFoodInput(values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.value);
    if (!isEdit) setValues(toFormValues());
  }

  const fieldProps = (field: keyof FoodFormValues) => ({
    id: `food-${field}`,
    value: values[field],
    "aria-invalid": Boolean(errors[field]),
    "aria-describedby": errors[field] ? `food-${field}-error` : undefined,
  });

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 className="mb-3 font-medium">{isEdit ? "Edit makanan" : "Tambah makanan"}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm sm:col-span-2" htmlFor="food-name">
          Nama
          <input
            {...fieldProps("name")}
            type="text"
            maxLength={80}
            className={inputClass}
            onChange={(e) => update("name", e.target.value)}
          />
          <FieldError id="food-name-error" message={errors.name} />
        </label>

        <label className="block text-sm" htmlFor="food-category">
          Kategori
          <select
            {...fieldProps("category")}
            className={inputClass}
            onChange={(e) => update("category", e.target.value)}
          >
            <option value="">Pilih kategori</option>
            {FOOD_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <FieldError id="food-category-error" message={errors.category} />
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm" htmlFor="food-quantity">
            Jumlah
            <input
              {...fieldProps("quantity")}
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              className={inputClass}
              onChange={(e) => update("quantity", e.target.value)}
            />
            <FieldError id="food-quantity-error" message={errors.quantity} />
          </label>
          <label className="block text-sm" htmlFor="food-unit">
            Satuan
            <select
              {...fieldProps("unit")}
              className={inputClass}
              onChange={(e) => update("unit", e.target.value)}
            >
              <option value="">Pilih</option>
              {FOOD_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
            <FieldError id="food-unit-error" message={errors.unit} />
          </label>
        </div>

        <label className="block text-sm" htmlFor="food-availableUntil">
          Tersedia sampai <span className="text-zinc-500">(opsional)</span>
          <input
            {...fieldProps("availableUntil")}
            type="date"
            className={inputClass}
            onChange={(e) => update("availableUntil", e.target.value)}
          />
          <FieldError id="food-availableUntil-error" message={errors.availableUntil} />
        </label>
      </div>

      <div className="mt-4 flex gap-2">
        <button
          type="submit"
          className="rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
        >
          {isEdit ? "Simpan perubahan" : "Tambah"}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm hover:border-zinc-400 dark:border-zinc-700"
          >
            Batal
          </button>
        )}
      </div>
    </form>
  );
}
