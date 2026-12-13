"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { toLocalDateString } from "@/lib/insights";
import { formatDateOnly } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
import { buildReport, type InventoryReport, type PriorityLevel } from "@/lib/report";

type State = { status: "loading" } | { status: "unavailable" } | { status: "ready"; report: InventoryReport };

const LEVEL: Record<PriorityLevel, { label: string; className: string }> = {
  lewat: { label: "Sudah lewat", className: "bg-red-50 text-red-800" },
  "hari-ini": { label: "Hari ini", className: "bg-amber-50 text-amber-800" },
  segera: { label: "Segera", className: "bg-orange-50 text-orange-800" },
  "tanpa-tanggal": { label: "Tanpa tanggal", className: "bg-[var(--surface-muted)] text-[var(--muted)]" },
};
const muted = "text-sm text-[var(--muted)]";

export function ReportView() {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    const result = loadInventory();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- LocalStorage dibaca setelah mount.
    setState(result.ok ? { status: "ready", report: buildReport(result.items, toLocalDateString(new Date())) } : { status: "unavailable" });
  }, []);

  if (state.status === "loading") return <p role="status" className={muted}>Menyusun laporan…</p>;
  if (state.status === "unavailable") return <p role="alert" className="status-alert">Data inventory di perangkat ini tidak dapat dibaca, sehingga laporan tidak dapat disusun.</p>;
  const { report } = state;
  if (report.totalItems === 0)
    return <div className="space-y-3"><EmptyState title="Belum ada data untuk dilaporkan" message="Laporan disusun dari data Inventory. Tambahkan makanan terlebih dahulu." /><p className="text-center text-sm"><Link href="/inventory" className="font-semibold text-[var(--accent)] underline">Buka Inventory</Link></p></div>;

  const units = report.quantityByUnit.map((u) => `${u.quantity} ${u.unit}`).join(" · ");
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className={muted}>Disusun dari data Inventory di perangkat ini per {formatDateOnly(report.today)}. Semua angka dihitung FoodLoop dengan aturan tetap, bukan AI.</p>
        <button type="button" className="button-secondary print:hidden" onClick={() => window.print()}>Cetak / simpan PDF</button>
      </div>

      <section aria-labelledby="r-overview" className="surface-card">
        <h2 id="r-overview" className="text-lg font-bold">1. Apa yang sedang terjadi</h2>
        <p className="mt-2 text-sm leading-6">
          Tercatat <strong>{report.totalItems} item</strong> ({units}). <strong>{report.priorities.filter((p) => p.level !== "tanpa-tanggal").length} item</strong> perlu diperhatikan karena batas tersedianya sudah lewat atau dalam 3 hari ke depan.
        </p>
        <h3 className="mt-4 text-sm font-bold">Kategori yang paling banyak tercatat</h3>
        <ul className="mt-2 space-y-2">
          {report.categories.map((c) => (
            <li key={c.label} className="text-sm">
              <div className="flex justify-between"><span>{c.label}</span><span className={muted}>{c.count} item · {c.percent}%</span></div>
              <div className="mt-1 h-2 rounded-full bg-[var(--surface-muted)]" aria-hidden="true"><div className="h-2 rounded-full bg-[var(--accent)]" style={{ width: `${c.percent}%` }} /></div>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="r-priority" className="surface-card">
        <h2 id="r-priority" className="text-lg font-bold">2. Item yang perlu diperhatikan lebih dulu</h2>
        {report.priorities.length === 0
          ? <p className={`mt-2 ${muted}`}>Tidak ada item yang batas tersedianya lewat atau dalam 3 hari, dan semua item memiliki tanggal.</p>
          : <ol className="mt-3 divide-y divide-[var(--line)]">
              {report.priorities.map((p) => (
                <li key={p.id} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:gap-4">
                  <span className={`w-fit shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${LEVEL[p.level].className}`}>{LEVEL[p.level].label}</span>
                  <div><p className="text-sm font-semibold">{p.name} <span className="font-normal text-[var(--muted)]">· {p.quantity} {p.unit} · {p.category}</span></p><p className={muted}>Mengapa: {p.reason}</p></div>
                </li>
              ))}
            </ol>}
      </section>

      <section aria-labelledby="r-actions" className="surface-card">
        <h2 id="r-actions" className="text-lg font-bold">3. Tindakan yang masuk akal</h2>
        <ul className="mt-3 space-y-3">
          {report.recommendations.map((r) => <li key={r.title}><p className="text-sm font-semibold">{r.title}</p><p className={muted}>{r.why}</p></li>)}
        </ul>
      </section>

      <section aria-labelledby="r-limits" className="surface-card">
        <h2 id="r-limits" className="text-lg font-bold">4. Keterbatasan laporan</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--muted)]">{report.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </section>
    </div>
  );
}
