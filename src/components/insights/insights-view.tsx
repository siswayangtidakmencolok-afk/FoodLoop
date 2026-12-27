"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { InventoryItemThumb } from "@/components/inventory/inventory-item-thumb";
import { EXPIRING_SOON_DAYS, computeInsights, toLocalDateString, type InventoryInsights } from "@/lib/insights";
import { formatDateOnly, type FoodItem } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
import { buildReport, type InventoryReport } from "@/lib/report";

type State =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; today: string; items: FoodItem[]; insights: InventoryInsights; report: InventoryReport };

function daysLabel(n: number) {
  return n === 0 ? "hari ini" : `${n} hari lagi`;
}

export function InsightsView() {
  const [state, setState] = useState<State>({ status: "loading" });

  const refresh = useCallback(() => {
    const result = loadInventory();
    const today = toLocalDateString(new Date());
    if (!result.ok) {
      setState({ status: "unavailable" });
      return;
    }
    setState({
      status: "ready",
      today,
      items: result.items,
      insights: computeInsights(result.items, today),
      report: buildReport(result.items, today),
    });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- LocalStorage dibaca setelah mount.
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  if (state.status === "loading") return <p className="text-sm text-[#5E4C3E]">Menghitung insight…</p>;
  if (state.status === "unavailable") {
    return (
      <p role="alert" className="status-alert">
        Data inventory di perangkat ini tidak dapat dibaca, sehingga insight tidak dapat dihitung.
      </p>
    );
  }

  const { insights, report, items, today } = state;
  if (insights.totalItems === 0) {
    return (
      <div className="space-y-3">
        <EmptyState title="Belum ada insight" message="Insight dihitung dari data Inventory. Tambahkan makanan terlebih dahulu." />
        <p className="text-center text-sm">
          <Link href="/inventory" className="font-semibold text-[#5C3A21] underline">Buka Inventory</Link>
        </p>
      </div>
    );
  }

  const expiredItems = insights.expired;
  const todayItems = insights.expiringSoon.filter((x) => x.daysLeft === 0).map((x) => x.item);
  const soonItems = insights.expiringSoon.filter((x) => x.daysLeft > 0);
  const laterItems = items.filter((i) => {
    if (!i.availableUntil || i.availableUntil <= today) return false;
    return !insights.expiringSoon.some((x) => x.item.id === i.id);
  });
  const noDateItems = items.filter((i) => !i.availableUntil);
  const atRiskCount = insights.expiringSoon.length + insights.expired.length;

  return (
    <div className="space-y-6">
      <p className="text-sm text-[#5E4C3E]">
        Dihitung secara deterministik dari data Inventory di perangkat ini per {formatDateOnly(today)}. Tanggal tercatat adalah referensi perencanaan, bukan bukti keamanan pangan.
      </p>

      {/* Overview KPIs — horizontal thin list */}
      <ul className="grid grid-cols-2 divide-y divide-[#E2D7CA] rounded-2xl border border-[#E2D7CA] bg-[#F5EFE6] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5E4C3E]">Total item</span>
          <span className="text-lg font-bold text-[#241B15]">{insights.totalItems}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#592D0B]">Habis ≤ {EXPIRING_SOON_DAYS} hari</span>
          <span className="text-lg font-bold text-[#A85D26]">{insights.expiringSoon.length}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5C2214]">Lewat tanggal</span>
          <span className="text-lg font-bold text-[#A84D35]">{insights.expired.length}</span>
        </li>
        <li className="flex items-center justify-between gap-2 px-4 py-2.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5E4C3E]">Tanpa tanggal</span>
          <span className="text-lg font-bold text-[#241B15]">{insights.withoutDate}</span>
        </li>
      </ul>

      {/* Priority Overview */}
      <section className="rounded-2xl border border-[#E2D7CA] bg-white p-5" aria-labelledby="surplus-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">PRIORITY OVERVIEW</p>
            <h2 id="surplus-heading" className="text-lg font-bold text-[#241B15]">Item yang perlu perhatian</h2>
          </div>
          <Link href="/inventory" className="button-secondary">Kelola di Inventory</Link>
        </div>
        {atRiskCount === 0 ? (
          <p className="mt-3 text-sm text-[#5E4C3E]">Tidak ada item yang lewat tanggal atau habis dalam {EXPIRING_SOON_DAYS} hari.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#E2D7CA]">
            {report.priorities.slice(0, 6).map((p) => {
              const matched = items.find((i) => i.id === p.id);
              return (
                <li key={p.id} className="flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center">
                  <div className="flex min-w-0 items-center gap-3">
                    <InventoryItemThumb
                      imageId={matched?.imageId}
                      category={matched?.category ?? "lainnya"}
                      alt={p.name}
                      sizeClass="size-12"
                    />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#241B15]">{p.name}</p>
                      <p className="text-xs text-[#5E4C3E]">
                        {p.quantity} {p.unit} · {matched?.availableUntil ? formatDateOnly(matched.availableUntil) : "Tanpa tanggal"} · {p.reason}
                      </p>
                    </div>
                  </div>
                  <Link href="/inventory" className="button-secondary shrink-0">Lihat item</Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Timeline & Category Breakdown */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#E2D7CA] bg-white p-5" aria-labelledby="timeline-heading">
          <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">TIMELINE</p>
          <h2 id="timeline-heading" className="text-lg font-bold text-[#241B15]">Pengelompokan tanggal</h2>
          <div className="mt-3 space-y-3 text-sm">
            {[
              { title: "Lewat tanggal", list: expiredItems, badge: "bg-[#FAE5DE] text-[#5C2214]" },
              { title: "Hari ini", list: todayItems, badge: "bg-[#FBEAD8] text-[#592D0B]" },
              { title: `Mendekati (1–${EXPIRING_SOON_DAYS} hari)`, list: soonItems.map((s) => s.item), badge: "bg-[#FBEAD8] text-[#592D0B]" },
              { title: "Tanggal lebih jauh", list: laterItems, badge: "bg-[#E2EDE5] text-[#213B28]" },
              { title: "Tanpa tanggal tercatat", list: noDateItems, badge: "bg-[#EDE4D8] text-[#5E4C3E]" },
            ].map((group) => (
              <div key={group.title} className="rounded-xl border border-[#E2D7CA] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#241B15]">{group.title}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${group.badge}`}>{group.list.length}</span>
                </div>
                {group.list.length > 0 && (
                  <p className="mt-1 truncate text-xs text-[#5E4C3E]">
                    {group.list.map((i) => `${i.name} (${i.quantity} ${i.unit})`).join(", ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-5">
          <section className="rounded-2xl border border-[#E2D7CA] bg-white p-5" aria-labelledby="category-heading">
            <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">KATEGORI</p>
            <h2 id="category-heading" className="text-lg font-bold text-[#241B15]">Distribusi per kategori</h2>
            <ul className="mt-3 divide-y divide-[#E2D7CA]">
              {report.categories.map((c) => (
                <li key={c.label} className="flex items-center justify-between py-2.5 text-sm">
                  <span className="text-[#241B15]">{c.label}</span>
                  <span className="font-semibold text-[#5C3A21]">{c.count} item ({c.percent}%)</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-[#E2D7CA] bg-white p-5" aria-labelledby="rec-heading">
            <p className="text-xs font-bold uppercase tracking-wider text-[#9C6B3F]">REKOMENDASI DETERMINISTIK</p>
            <h2 id="rec-heading" className="text-lg font-bold text-[#241B15]">Langkah berdasarkan data</h2>
            {report.recommendations.length === 0 ? (
              <p className="mt-2 text-sm text-[#5E4C3E]">Belum ada rekomendasi mendesak berdasarkan data saat ini.</p>
            ) : (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-[#241B15]">
                {report.recommendations.map((rec, i) => (
                  <li key={i}>
                    <span className="font-semibold">{rec.title}:</span> {rec.why}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {soonItems.length > 0 && (
        <section className="rounded-2xl border border-[#E2D7CA] bg-white p-5" aria-labelledby="soon-heading">
          <h2 id="soon-heading" className="font-bold text-[#241B15]">Detail item mendekati tanggal</h2>
          <ul className="mt-2 divide-y divide-[#E2D7CA]">
            {soonItems.map(({ item, daysLeft }) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-2 py-2.5 text-sm">
                <span>{item.name} · {item.quantity} {item.unit}</span>
                <span className="rounded-full bg-[#FBEAD8] px-3 py-0.5 text-xs font-semibold text-[#592D0B]">{daysLabel(daysLeft)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
