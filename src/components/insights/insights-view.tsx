"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { EXPIRING_SOON_DAYS, computeInsights, toLocalDateString, type InventoryInsights } from "@/lib/insights";
import { categoryLabel, formatDateOnly } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";

type State =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; today: string; insights: InventoryInsights };

const card = "rounded-lg border border-zinc-200 p-4 dark:border-zinc-800";
const muted = "text-sm text-zinc-600 dark:text-zinc-400";

function daysLabel(daysLeft: number): string {
  return daysLeft === 0 ? "hari ini" : `${daysLeft} hari lagi`;
}

export function InsightsView() {
  const [state, setState] = useState<State>({ status: "loading" });

  // LocalStorage dan tanggal lokal perangkat hanya tersedia di browser.
  useEffect(() => {
    const result = loadInventory();
    const today = toLocalDateString(new Date());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sinkronisasi satu kali dari LocalStorage
    setState(result.ok ? { status: "ready", today, insights: computeInsights(result.items, today) } : { status: "unavailable" });
  }, []);

  if (state.status === "loading") return <p className={muted}>Menghitung insight…</p>;

  if (state.status === "unavailable") {
    return (
      <p role="alert" className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        Data inventory di perangkat ini tidak dapat dibaca, sehingga insight tidak dapat dihitung.
      </p>
    );
  }

  const { insights, today } = state;

  if (insights.totalItems === 0) {
    return (
      <div className="space-y-3">
        <EmptyState title="Belum ada insight" message="Insight dihitung dari data Inventory. Tambahkan makanan terlebih dahulu." />
        <p className="text-center text-sm">
          <Link href="/inventory" className="text-emerald-700 underline dark:text-emerald-400">
            Buka Inventory
          </Link>
        </p>
      </div>
    );
  }

  const atRiskCount = insights.expiringSoon.length + insights.expired.length;

  return (
    <div className="space-y-6">
      <p className={muted}>Dihitung dari data Inventory di perangkat ini per {formatDateOnly(today)}.</p>

      <ul className="grid gap-4 sm:grid-cols-3">
        <li className={card}>
          <p className={muted}>Total item</p>
          <p className="mt-1 text-2xl font-semibold">{insights.totalItems}</p>
        </li>
        <li className={card}>
          <p className={muted}>Habis dalam {EXPIRING_SOON_DAYS} hari</p>
          <p className="mt-1 text-2xl font-semibold text-amber-700 dark:text-amber-400">{insights.expiringSoon.length}</p>
        </li>
        <li className={card}>
          <p className={muted}>Sudah lewat tanggal</p>
          <p className="mt-1 text-2xl font-semibold text-red-700 dark:text-red-400">{insights.expired.length}</p>
        </li>
      </ul>

      <section className={card} aria-labelledby="surplus-heading">
        <h2 id="surplus-heading" className="font-medium">Ringkasan surplus berisiko</h2>
        {atRiskCount === 0 ? (
          <p className={`mt-2 ${muted}`}>Tidak ada item yang lewat tanggal atau habis dalam {EXPIRING_SOON_DAYS} hari.</p>
        ) : (
          <>
            <p className={`mt-1 ${muted}`}>
              {atRiskCount} item lewat tanggal atau habis dalam {EXPIRING_SOON_DAYS} hari. Jumlah dihitung per satuan.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {insights.atRiskByUnit.map((t) => (
                <li key={t.unit} className="rounded-md bg-zinc-100 px-3 py-1 text-sm dark:bg-zinc-800">
                  {t.quantity} {t.unit} <span className="text-zinc-500">({t.count} item)</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {insights.withoutDate > 0 && (
          <p className={`mt-3 ${muted}`}>{insights.withoutDate} item tanpa tanggal tidak ikut dihitung.</p>
        )}
      </section>

      {insights.expiringSoon.length > 0 && (
        <section className={card} aria-labelledby="soon-heading">
          <h2 id="soon-heading" className="font-medium">Segera habis masa tersedianya</h2>
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {insights.expiringSoon.map(({ item, daysLeft }) => (
              <li key={item.id} className="flex justify-between gap-2 py-2 text-sm">
                <span>
                  {item.name} · {item.quantity} {item.unit}
                </span>
                <span className="text-amber-700 dark:text-amber-400">{daysLabel(daysLeft)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {insights.expired.length > 0 && (
        <section className={card} aria-labelledby="expired-heading">
          <h2 id="expired-heading" className="font-medium">Sudah lewat tanggal</h2>
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {insights.expired.map((item) => (
              <li key={item.id} className="flex justify-between gap-2 py-2 text-sm">
                <span>
                  {item.name} · {item.quantity} {item.unit}
                </span>
                <span className="text-red-700 dark:text-red-400">{formatDateOnly(item.availableUntil ?? "")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={card} aria-labelledby="category-heading">
        <h2 id="category-heading" className="font-medium">Item per kategori</h2>
        <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
          {insights.byCategory.map((c) => (
            <li key={c.category} className="flex justify-between py-2 text-sm">
              <span>{categoryLabel(c.category)}</span>
              <span className="font-medium">{c.count}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
