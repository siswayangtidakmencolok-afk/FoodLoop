"use client";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { FoodItemForm } from "@/components/inventory/food-item-form";
import { FOOD_CATEGORIES, categoryLabel, createFoodItem, filterByCategory, formatDateOnly, updateFoodItem, type FoodCategory, type FoodItem, type FoodItemInput } from "@/lib/inventory";
import { loadInventory, saveInventory } from "@/lib/inventory-storage";
type StorageStatus = "loading" | "ready" | "unavailable" | "save-failed";
export function InventoryManager() {
  const [items, setItems] = useState<FoodItem[]>([]);
  const [status, setStatus] = useState<StorageStatus>("loading");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<FoodCategory | "all">("all");
  const [search, setSearch] = useState("");
  useEffect(() => {
    const result = loadInventory();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- LocalStorage hanya tersedia setelah mount.
    setItems(result.ok ? result.items : []);
    setStatus(result.ok ? "ready" : "unavailable");
  }, []);
  function commit(next: FoodItem[]) {
    setItems(next);
    if (status === "unavailable") return;
    setStatus(saveInventory(next) ? "ready" : "save-failed");
  }
  function handleAdd(input: FoodItemInput) { commit([createFoodItem(input), ...items]); }
  function handleUpdate(id: string, input: FoodItemInput) {
    commit(items.map((item) => item.id === id ? updateFoodItem(item, input) : item));
    setEditingId(null);
  }
  function handleDelete(item: FoodItem) {
    if (!window.confirm(`Hapus "${item.name}" dari inventory?`)) return;
    commit(items.filter((i) => i.id !== item.id));
    if (editingId === item.id) setEditingId(null);
  }
  const visible = useMemo(() => filterByCategory(items, filter).filter((item) =>
    item.name.toLocaleLowerCase("id-ID").includes(search.trim().toLocaleLowerCase("id-ID"))), [items, filter, search]);
  if (status === "loading") return <p className="text-sm text-[var(--muted)]">Memuat inventory…</p>;
  return <div className="space-y-7">
    {status === "unavailable" && <p role="alert" className="status-alert">Penyimpanan lokal tidak tersedia atau datanya tidak dapat dibaca. Perubahan hanya berlaku sampai halaman ditutup.</p>}
    {status === "save-failed" && <p role="alert" className="status-danger">Perubahan terakhir gagal disimpan ke perangkat. Data mungkin hilang setelah refresh.</p>}
    <FoodItemForm onSubmit={handleAdd} />
    <section aria-labelledby="inventory-list-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="page-eyebrow">YOUR STOCK</p><h2 id="inventory-list-heading" className="text-xl font-bold tracking-tight">Daftar makanan <span className="text-sm font-medium text-[var(--muted)]">({visible.length})</span></h2></div>
        <span className="rounded-full bg-[var(--surface-muted)] px-3 py-1 text-xs font-semibold text-[var(--muted)]">{items.length} item tersimpan</span>
      </div>
      <div className="surface-card grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="block text-sm font-medium" htmlFor="inventory-search">Cari makanan
          <input id="inventory-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari berdasarkan nama…" className="field-control" />
        </label>
        <label className="block text-sm font-medium" htmlFor="category-filter">Kategori
          <select id="category-filter" value={filter} onChange={(e) => setFilter(e.target.value as FoodCategory | "all")} className="field-control">
            <option value="all">Semua kategori</option>{FOOD_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      </div>
      {items.length === 0 ? <EmptyState title="Belum ada data makanan" message="Tambahkan makanan pertama Anda melalui formulir di atas." /> :
       visible.length === 0 ? <EmptyState title="Tidak ada item yang cocok" message="Coba ubah kata pencarian atau filter kategori." /> :
       <ul className="grid gap-3">{visible.map((item) => editingId === item.id ?
         <li key={item.id}><FoodItemForm item={item} onSubmit={(input) => handleUpdate(item.id, input)} onCancel={() => setEditingId(null)} /></li> :
         <li key={item.id} className="surface-card flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
           <div className="flex min-w-0 items-start gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-lg" aria-hidden="true">🥬</span><div className="min-w-0">
             <p className="truncate font-semibold">{item.name}</p><p className="mt-1 text-sm text-[var(--muted)]">{item.quantity} {item.unit} · {categoryLabel(item.category)}</p>
             {item.availableUntil && <p className="mt-1 text-xs text-[var(--muted)]">Tersedia sampai {formatDateOnly(item.availableUntil)}</p>}
           </div></div>
           <div className="flex shrink-0 gap-2"><button type="button" onClick={() => setEditingId(item.id)} className="button-secondary">Edit</button><button type="button" onClick={() => handleDelete(item)} className="button-secondary border-red-200 text-red-700 hover:bg-red-50">Hapus</button></div>
         </li>)}</ul>}
    </section>
  </div>;
}