"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { EXPIRING_SOON_DAYS, computeInsights, toLocalDateString, type InventoryInsights } from "@/lib/insights";
import { categoryLabel, formatDateOnly } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
type State = { status: "loading" } | { status: "unavailable" } | { status: "ready"; today: string; insights: InventoryInsights };
function daysLabel(n: number) { return n === 0 ? "hari ini" : `${n} hari lagi`; }
export function InsightsView() {
  const [state,setState]=useState<State>({status:"loading"});
  useEffect(()=>{const result=loadInventory();const today=toLocalDateString(new Date());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- LocalStorage dibaca setelah mount.
    setState(result.ok?{status:"ready",today,insights:computeInsights(result.items,today)}:{status:"unavailable"});},[]);
  if(state.status==="loading") return <p className="text-sm text-[var(--muted)]">Menghitung insight…</p>;
  if(state.status==="unavailable") return <p role="alert" className="status-alert">Data inventory di perangkat ini tidak dapat dibaca, sehingga insight tidak dapat dihitung.</p>;
  const {insights,today}=state;
  if(insights.totalItems===0) return <div className="space-y-3"><EmptyState title="Belum ada insight" message="Insight dihitung dari data Inventory. Tambahkan makanan terlebih dahulu."/><p className="text-center text-sm"><Link href="/inventory" className="font-semibold text-[var(--accent)] underline">Buka Inventory</Link></p></div>;
  const atRiskCount=insights.expiringSoon.length+insights.expired.length;
  return <div className="space-y-5">
    <p className="text-sm text-[var(--muted)]">Dihitung dari data Inventory di perangkat ini per {formatDateOnly(today)}.</p>
    <ul className="grid gap-3 sm:grid-cols-3">
      <li className="surface-card"><p className="text-sm text-[var(--muted)]">Total item</p><p className="mt-1 text-3xl font-bold">{insights.totalItems}</p></li>
      <li className="surface-card"><p className="text-sm text-[var(--muted)]">Habis dalam {EXPIRING_SOON_DAYS} hari</p><p className="mt-1 text-3xl font-bold text-amber-700">{insights.expiringSoon.length}</p></li>
      <li className="surface-card"><p className="text-sm text-[var(--muted)]">Sudah lewat tanggal</p><p className="mt-1 text-3xl font-bold text-red-700">{insights.expired.length}</p></li>
    </ul>
    <section className="surface-card" aria-labelledby="surplus-heading"><p className="page-eyebrow">PRIORITY OVERVIEW</p><h2 id="surplus-heading" className="text-lg font-bold">Ringkasan surplus berisiko</h2>
      {atRiskCount===0?<p className="mt-2 text-sm text-[var(--muted)]">Tidak ada item yang lewat tanggal atau habis dalam {EXPIRING_SOON_DAYS} hari.</p>:<><p className="mt-1 text-sm text-[var(--muted)]">{atRiskCount} item lewat tanggal atau habis dalam {EXPIRING_SOON_DAYS} hari. Jumlah dihitung per satuan.</p><ul className="mt-3 flex flex-wrap gap-2">{insights.atRiskByUnit.map(t=><li key={t.unit} className="rounded-lg bg-[var(--accent-soft)] px-3 py-2 text-sm font-semibold text-[#9a3412]">{t.quantity} {t.unit} <span className="font-normal text-[#8b6b56]">({t.count} item)</span></li>)}</ul></>}
      {insights.withoutDate>0&&<p className="mt-3 text-sm text-[var(--muted)]">{insights.withoutDate} item tanpa tanggal tidak ikut dihitung.</p>}
    </section>
    {insights.expiringSoon.length>0&&<section className="surface-card" aria-labelledby="soon-heading"><h2 id="soon-heading" className="font-bold">Segera habis masa tersedianya</h2><ul className="mt-2 divide-y divide-[var(--line)]">{insights.expiringSoon.map(({item,daysLeft})=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{item.name} · {item.quantity} {item.unit}</span><span className="rounded-full bg-amber-50 px-3 py-1 font-semibold text-amber-800">{daysLabel(daysLeft)}</span></li>)}</ul></section>}
    {insights.expired.length>0&&<section className="surface-card" aria-labelledby="expired-heading"><h2 id="expired-heading" className="font-bold">Sudah lewat tanggal</h2><ul className="mt-2 divide-y divide-[var(--line)]">{insights.expired.map(item=><li key={item.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm"><span>{item.name} · {item.quantity} {item.unit}</span><span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-800">{formatDateOnly(item.availableUntil??"")}</span></li>)}</ul></section>}
    <section className="surface-card" aria-labelledby="category-heading"><h2 id="category-heading" className="font-bold">Item per kategori</h2><ul className="mt-2 divide-y divide-[var(--line)]">{insights.byCategory.map(c=><li key={c.category} className="flex justify-between py-3 text-sm"><span>{categoryLabel(c.category)}</span><span className="font-semibold">{c.count}</span></li>)}</ul></section>
  </div>;
}