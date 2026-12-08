"use client";

import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { FoodItemForm } from "@/components/inventory/food-item-form";
import {
  FOOD_CATEGORIES,
  categoryLabel,
  createFoodItem,
  filterByCategory,
  formatDateOnly,
  updateFoodItem,
  type FoodCategory,
  type FoodItem,
  type FoodItemInput,
} from "@/lib/inventory";
import { loadInventory, saveInventory } from "@/lib/inventory-storage";

type StorageStatus = "loading" | "ready" | "unavailable" | "save-failed";

export function InventoryManager() {
  const [items, setItems] = useState<FoodItem[]>([]);
  const [status, setStatus] = useState<StorageStatus>("loading");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FoodCategory | "all">("all");

  // Baca sekali setelah mount. Penyimpanan hanya terjadi lewat aksi pengguna,
  // jadi daftar kosong awal tidak pernah menimpa data tersimpan.
  useEffect(() => {
    const result = loadInventory();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sinkronisasi satu kali dari LocalStorage (tidak tersedia saat render server)
    setItems(result.ok ? result.items : []);
    setStatus(result.ok ? "ready" : "unavailable");
  }, []);

  function commit(next: FoodItem[]) {
    setItems(next);
    // Jika data lama gagal dibaca, jangan menimpanya; perubahan hanya berlaku di sesi ini.
    if (status === "unavailable") return;
    setStatus(saveInventory(next) ? "ready" : "save-failed");
  }

  function handleAdd(input: FoodItemInput) {
    commit([createFoodItem(input), ...items]);
  }

  function handleUpdate(id: string, input: FoodItemInput) {
    commit(items.map((item) => (item.id === id ? updateFoodItem(item, input) : item)));
    setEditingId(null);
  }

  function handleDelete(item: FoodItem) {
    if (!window.confirm(`Hapus "${item.name}" dari inventory?`)) return;
    commit(items.filter((i) => i.id !== item.id));
    if (editingId === item.id) setEditingId(null);
  }

  if (status === "loading") {
    return <p className="text-sm text-zinc-600 dark:text-zinc-400">Memuat inventory…</p>;
  }

  const visible = filterByCategory(items, filter);

  return (
    <div className="space-y-6">
      {status === "unavailable" && (
        <p role="alert" className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          Penyimpanan lokal tidak tersedia atau datanya tidak dapat dibaca. Perubahan hanya
          berlaku sampai halaman ditutup.
        </p>
      )}
      {status === "save-failed" && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          Perubahan terakhir gagal disimpan ke perangkat. Data mungkin hilang setelah refresh.
        </p>
      )}

      <FoodItemForm onSubmit={handleAdd} />

      <section aria-labelledby="inventory-list-heading">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h2 id="inventory-list-heading" className="font-medium">
            Daftar makanan <span className="text-sm font-normal text-zinc-500">({visible.length})</span>
          </h2>
          <label className="text-sm" htmlFor="category-filter">
            Filter kategori{" "}
            <select
              id="category-filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value as FoodCategory | "all")}
              className="ml-1 rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
            >
              <option value="all">Semua</option>
              {FOOD_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {items.length === 0 ? (
          <EmptyState title="Belum ada data makanan" message="Tambahkan makanan pertama Anda melalui formulir di atas." />
        ) : visible.length === 0 ? (
          <EmptyState title="Tidak ada item" message="Tidak ada makanan pada kategori ini." />
        ) : (
          <ul className="space-y-3">
            {visible.map((item) =>
              editingId === item.id ? (
                <li key={item.id}>
                  <FoodItemForm
                    item={item}
                    onSubmit={(input) => handleUpdate(item.id, input)}
                    onCancel={() => setEditingId(null)}
                  />
                </li>
              ) : (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
                >
                  <div>
                    <p className="font-medium">{item.name}</p>
                    <p className="text-sm text-zinc-600 dark:text-zinc-400">
                      {item.quantity} {item.unit} · {categoryLabel(item.category)}
                      {item.availableUntil && <> · Tersedia sampai {formatDateOnly(item.availableUntil)}</>}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(item.id)}
                      className="rounded-md border border-zinc-300 px-3 py-1 text-sm hover:border-emerald-500 dark:border-zinc-700"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"
                    >
                      Hapus
                    </button>
                  </div>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
