"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { computeInsights, toLocalDateString, type InventoryInsights } from "@/lib/insights";
import { loadInventory } from "@/lib/inventory-storage";
import { categoryLabel, type FoodItem } from "@/lib/inventory";
type DashboardState = { status: "loading" } | { status: "unavailable" } | { status: "ready"; items: FoodItem[]; insights: InventoryInsights };
const shortcuts = [
  { href: "/inventory", label: "Kelola inventory", description: "Tambah atau perbarui stok makanan.", icon: "📦" },
  { href: "/insights", label: "Lihat waste insights", description: "Temukan item yang perlu diprioritaskan.", icon: "📊" },
  { href: "/assistant", label: "Tanya AI Assistant", description: "Dapatkan penjelasan berbasis data stok.", icon: "✦" },
];
export function DashboardView() {
  const [state, setState] = useState<DashboardState>({ status: "loading" });
  useEffect(() => {
    const result = loadInventory(); const today = toLocalDateString(new Date());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- baca LocalStorage setelah mount.
    setState(result.ok ? { status: "ready", items: result.items, insights: computeInsights(result.items, today) } : { status: "unavailable" });
  }, []);
  if (state.status === "loading") return <p className="text-sm text-[var(--muted)]">Menyiapkan ringkasan FoodLoop…</p>;
  if (state.status === "unavailable") return <p role="alert" className="status-alert">Data inventory lokal tidak dapat dibaca. Periksa pengaturan penyimpanan browser.</p>;
  const { items, insights } = state;
  const stats = [
    { label: "Total makanan", value: insights.totalItems, note: "Item tercatat", icon: "🥗", tone: "bg-orange-50" },
    { label: "Segera habis", value: insights.expiringSoon.length, note: "Dalam 3 hari", icon: "⏳", tone: "bg-amber-50" },
    { label: "Lewat tanggal", value: insights.expired.length, note: "Perlu ditinjau", icon: "⚠️", tone: "bg-red-50" },
    { label: "Tanpa tanggal", value: insights.withoutDate, note: "Belum ada batas waktu", icon: "🗓️", tone: "bg-stone-100" },
  ];
  return <div className="space-y-7">
    <section className="relative overflow-hidden rounded-[1.4rem] bg-[#2b211b] px-6 py-8 text-white shadow-[0_18px_50px_rgba(55,35,20,.12)] sm:px-9 sm:py-10">
      <div className="pointer-events-none absolute -right-12 -top-20 size-72 rounded-full border-[38px] border-white/5" /><div className="pointer-events-none absolute -bottom-28 right-28 size-64 rounded-full bg-orange-600/20 blur-3xl" />
      <div className="relative max-w-2xl"><p className="text-xs font-bold uppercase tracking-[.18em] text-orange-300">LESS WASTE, MORE VALUE</p><h2 className="mt-3 text-3xl font-bold leading-tight tracking-[-.045em] sm:text-4xl">Kelola makanan dengan lebih cerdas.</h2><p className="mt-3 max-w-xl text-sm leading-6 text-stone-300 sm:text-base">Pantau persediaan, kenali potensi surplus lebih awal, dan ambil keputusan berdasarkan data.</p><Link href="/inventory" className="mt-6 inline-flex min-h-11 items-center rounded-xl bg-[#ea6a24] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#d45517]">Buka inventory <span aria-hidden="true" className="ml-2">→</span></Link></div>
    </section>
    <section aria-labelledby="overview-heading"><div className="mb-3 flex items-end justify-between gap-3"><div><p className="page-eyebrow">AT A GLANCE</p><h2 id="overview-heading" className="text-xl font-bold tracking-tight">Ringkasan persediaan</h2></div><Link href="/insights" className="text-sm font-semibold text-[var(--accent)] hover:underline">Semua insight →</Link></div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{stats.map((s) => <li key={s.label} className="surface-card flex items-center gap-4"><span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${s.tone}`} aria-hidden="true">{s.icon}</span><div><p className="text-sm text-[var(--muted)]">{s.label}</p><p className="mt-0.5 text-2xl font-bold tracking-tight">{s.value}</p><p className="text-xs text-[var(--muted)]">{s.note}</p></div></li>)}</ul>
    </section>
    <section className="grid gap-5 lg:grid-cols-[1.2fr_.8fr]">
      <div className="surface-card"><p className="page-eyebrow">QUICK ACCESS</p><h2 className="text-xl font-bold tracking-tight">Lanjutkan pekerjaan</h2><div className="mt-4 grid gap-3">{shortcuts.map((s) => <Link key={s.href} href={s.href} className="group flex items-center gap-3 rounded-xl border border-[var(--line)] p-3 transition hover:border-orange-300 hover:bg-orange-50/60"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--surface-muted)] text-lg">{s.icon}</span><span className="min-w-0 flex-1"><span className="block font-semibold">{s.label}</span><span className="mt-0.5 block text-sm text-[var(--muted)]">{s.description}</span></span><span className="text-lg text-[var(--muted)] transition group-hover:translate-x-1 group-hover:text-[var(--accent)]" aria-hidden="true">→</span></Link>)}</div></div>
      <div className="surface-card"><p className="page-eyebrow">CATEGORY MIX</p><h2 className="text-xl font-bold tracking-tight">Komposisi makanan</h2>{insights.byCategory.length === 0 ? <p className="mt-4 text-sm text-[var(--muted)]">Belum ada kategori untuk ditampilkan.</p> : <ul className="mt-4 space-y-4">{insights.byCategory.slice(0,5).map((c) => <li key={c.category}><div className="mb-1.5 flex justify-between gap-3 text-sm"><span>{categoryLabel(c.category)}</span><span className="font-semibold tabular-nums">{c.count}</span></div><div className="h-2 overflow-hidden rounded-full bg-[var(--surface-muted)]"><div className="h-full rounded-full bg-[#d95b1b]" style={{width:`${Math.max(4,c.count/insights.totalItems*100)}%`}} /></div></li>)}</ul>}</div>
    </section>
    {items.length === 0 && <div className="status-alert">Mulai dengan menambahkan makanan ke Inventory. Ringkasan akan terisi otomatis dari data yang Anda simpan.</div>}
    <p className="text-xs text-[var(--muted)]">Ringkasan dihitung langsung dari data Inventory di perangkat ini. Tidak ada angka yang dibuat oleh AI.</p>
  </div>;
}