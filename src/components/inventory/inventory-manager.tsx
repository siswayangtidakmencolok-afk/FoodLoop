"use client";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { FoodItemForm } from "@/components/inventory/food-item-form";
import { InventoryItemThumb } from "@/components/inventory/inventory-item-thumb";
import { computeInsights, toLocalDateString } from "@/lib/insights";
import {
  FOOD_CATEGORIES,
  categoryLabel,
  createFoodItem,
  filterByCategory,
  filterByStatus,
  formatDateOnly,
  getInventoryItemStatus,
  sortInventoryItems,
  updateFoodItem,
  type FoodCategory,
  type FoodItem,
  type FoodItemInput,
  type InventoryItemStatus,
  type InventorySortOrder,
  type InventoryStatusFilter,
} from "@/lib/inventory";
import { deleteInventoryImage } from "@/lib/inventory-image-storage";
import { loadInventory, saveInventory } from "@/lib/inventory-storage";

type StorageStatus = "loading" | "ready" | "unavailable" | "save-failed";

const STATUS_BADGE: Record<InventoryItemStatus, { label: string; cls: string }> = {
  expired: { label: "Lewat tanggal", cls: "bg-[#FAE5DE] text-[#5C2214]" },
  soon: { label: "Segera habis", cls: "bg-[#FBEAD8] text-[#592D0B]" },
  ok: { label: "Masih aman tercatat", cls: "bg-[#E2EDE5] text-[#213B28]" },
  "no-date": { label: "Tanpa tanggal", cls: "bg-[#EDE4D8] text-[#5E4C3E]" },
};

export function InventoryManager() {
  const [items, setItems] = useState<FoodItem[]>([]);
  const [status, setStatus] = useState<StorageStatus>("loading");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<FoodCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<InventoryStatusFilter>("all");
  const [sortOrder, setSortOrder] = useState<InventorySortOrder>("newest");
  const [search, setSearch] = useState("");
  const today = useMemo(() => toLocalDateString(new Date()), []);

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

  function handleAdd(input: FoodItemInput) {
    commit([createFoodItem(input), ...items]);
  }

  function handleUpdate(id: string, input: FoodItemInput) {
    const prev = items.find((i) => i.id === id);
    if (prev?.imageId && prev.imageId !== input.imageId) {
      void deleteInventoryImage(prev.imageId);
    }
    commit(items.map((item) => (item.id === id ? updateFoodItem(item, input) : item)));
    setEditingId(null);
  }

  function handleDelete(item: FoodItem) {
    if (!window.confirm(`Hapus "${item.name}" dari inventory?`)) return;
    if (item.imageId) void deleteInventoryImage(item.imageId);
    commit(items.filter((i) => i.id !== item.id));
    if (editingId === item.id) setEditingId(null);
  }

  function clearFilters() {
    setSearch("");
    setCategoryFilter("all");
    setStatusFilter("all");
    setSortOrder("newest");
  }

  const insights = useMemo(() => computeInsights(items, today), [items, today]);
  const visible = useMemo(() => {
    const byCat = filterByCategory(items, categoryFilter);
    const byStat = filterByStatus(byCat, statusFilter, today);
    const q = search.trim().toLocaleLowerCase("id-ID");
    const bySearch = q ? byStat.filter((i) => i.name.toLocaleLowerCase("id-ID").includes(q)) : byStat;
    return sortInventoryItems(bySearch, sortOrder);
  }, [items, categoryFilter, statusFilter, search, sortOrder, today]);

  const hasActiveFilters =
    search.trim() !== "" || categoryFilter !== "all" || statusFilter !== "all" || sortOrder !== "newest";

  if (status === "loading") return <p className="text-sm text-[#5E4C3E]">Memuat inventory…</p>;

  return (
    <div className="space-y-6">
      {status === "unavailable" && (
        <p role="alert" className="status-alert">
          Penyimpanan lokal tidak tersedia atau datanya tidak dapat dibaca. Perubahan hanya berlaku sampai halaman ditutup.
        </p>
      )}
      {status === "save-failed" && (
        <p role="alert" className="status-danger">
          Perubahan terakhir gagal disimpan ke perangkat. Data mungkin hilang setelah refresh.
        </p>
      )}

      {/* Overview KPIs — horizontal thin list */}
      <ul className="grid grid-cols-2 divide-y divide-[#E2D7CA] rounded-2xl border border-[#E2D7CA] bg-[#F5EFE6] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5E4C3E]">Total item</span>
          <span className="text-lg font-bold text-[#241B15]">{insights.totalItems}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#592D0B]">Mendekati</span>
          <span className="text-lg font-bold text-[#A85D26]">{insights.expiringSoon.length}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5C2214]">Lewat tanggal</span>
          <span className="text-lg font-bold text-[#A84D35]">{insights.expired.length}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#213B28]">Kategori</span>
          <span className="text-lg font-bold text-[#3E6248]">{insights.byCategory.length}</span>
        </li>
      </ul>

      <FoodItemForm onSubmit={handleAdd} />

      <section aria-labelledby="inventory-list-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">DAFTAR STOK</p>
            <h2 id="inventory-list-heading" className="text-xl font-bold tracking-tight text-[#241B15]">
              Daftar makanan <span className="text-sm font-medium text-[#5E4C3E]">({visible.length})</span>
            </h2>
          </div>
          {hasActiveFilters && (
            <button type="button" onClick={clearFilters} className="button-secondary">
              Reset filter
            </button>
          )}
        </div>

        <div className="grid gap-3 rounded-2xl border border-[#E2D7CA] bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block text-sm font-medium text-[#241B15]" htmlFor="inventory-search">
            Cari makanan
            <input
              id="inventory-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari berdasarkan nama…"
              className="field-control"
            />
          </label>
          <label className="block text-sm font-medium text-[#241B15]" htmlFor="category-filter">
            Kategori
            <select
              id="category-filter"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as FoodCategory | "all")}
              className="field-control"
            >
              <option value="all">Semua kategori</option>
              {FOOD_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-[#241B15]" htmlFor="status-filter">
            Status
            <select
              id="status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as InventoryStatusFilter)}
              className="field-control"
            >
              <option value="all">Semua status</option>
              <option value="expired">Lewat tanggal</option>
              <option value="soon">Segera habis (≤ 3 hari)</option>
              <option value="ok">Masih aman tercatat</option>
              <option value="no-date">Tanpa tanggal</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-[#241B15]" htmlFor="sort-order">
            Urutkan
            <select
              id="sort-order"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as InventorySortOrder)}
              className="field-control"
            >
              <option value="newest">Terbaru ditambahkan</option>
              <option value="date-asc">Tanggal terdekat</option>
              <option value="date-desc">Tanggal terjauh</option>
            </select>
          </label>
        </div>

        {items.length === 0 ? (
          <EmptyState title="Belum ada data makanan" message="Tambahkan makanan pertama Anda melalui formulir di atas." />
        ) : visible.length === 0 ? (
          <EmptyState title="Tidak ada item yang cocok" message="Coba ubah kata pencarian atau filter yang aktif." />
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {visible.map((item) =>
              editingId === item.id ? (
                <li key={item.id} className="md:col-span-2">
                  <FoodItemForm item={item} onSubmit={(input) => handleUpdate(item.id, input)} onCancel={() => setEditingId(null)} />
                </li>
              ) : (
                <li key={item.id} className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2D7CA] bg-white p-4 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 items-start gap-3">
                    <InventoryItemThumb imageId={item.imageId} category={item.category} alt={item.name} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-[#241B15]">{item.name}</p>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_BADGE[getInventoryItemStatus(item, today)].cls}`}>
                          {STATUS_BADGE[getInventoryItemStatus(item, today)].label}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#5E4C3E]">
                        {item.quantity} {item.unit} · {categoryLabel(item.category)}
                      </p>
                      <p className="mt-0.5 text-xs text-[#8A7666]">
                        {item.availableUntil ? `Tercatat sampai ${formatDateOnly(item.availableUntil)}` : "Belum ada tanggal tercatat"}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => setEditingId(item.id)} className="button-secondary">Edit</button>
                    <button type="button" onClick={() => handleDelete(item)} className="button-secondary border-[#FAE5DE] text-[#A84D35] hover:bg-[#FAE5DE]/50">Hapus</button>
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
