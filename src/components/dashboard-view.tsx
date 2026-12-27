"use client";
// Dashboard FoodLoop sesuai referensi Stitch (desktop + mobile), dengan data nyata.
// Semua angka berasal dari Inventory perangkat via buildDashboardView (deterministik).
// Bagian referensi yang membutuhkan data yang tidak dimiliki aplikasi (tren waste
// multi-minggu, riwayat Food Check, log aktivitas) sengaja tidak ditampilkan, bukan
// dipalsukan; penggantinya adalah komposisi kategori dan surplus berisiko per satuan.
import Link from "next/link";
import { useEffect, useState } from "react";
import { toLocalDateString } from "@/lib/insights";
import { loadInventory } from "@/lib/inventory-storage";
import {
  buildDashboardView,
  type DashboardItemLevel,
  type DashboardPriorityCard,
  type DashboardRecentRow,
  type DashboardViewData,
} from "@/lib/dashboard-view";
import { EmptyState } from "@/components/empty-state";

type DashboardState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "ready"; data: DashboardViewData };

const LEVEL_CHIP: Record<DashboardItemLevel, { label: string; className: string }> = {
  lewat: { label: "Lewat batas", className: "dash-chip dash-chip-alert" },
  "hari-ini": { label: "Hari ini", className: "dash-chip dash-chip-warn" },
  segera: { label: "Gunakan segera", className: "dash-chip dash-chip-warn" },
  "tanpa-tanggal": { label: "Tanpa tanggal", className: "dash-chip dash-chip-neutral" },
  jauh: { label: "Jendela aman", className: "dash-chip dash-chip-good" },
};

const PRIORITY_LABEL: Record<DashboardPriorityCard["level"], string> = {
  lewat: "Lewat batas",
  "hari-ini": "Hari ini",
  segera: "Segera",
  "tanpa-tanggal": "Tanpa tanggal",
};

const PRIORITY_CHIP: Record<DashboardPriorityCard["level"], string> = {
  lewat: "dash-chip dash-chip-alert",
  "hari-ini": "dash-chip dash-chip-warn",
  segera: "dash-chip dash-chip-warn",
  "tanpa-tanggal": "dash-chip dash-chip-neutral",
};

function BotanicalAccent() {
  // Aksen garis tumbuhan dari referensi Stitch; dekorasi statis non-interaktif.
  return (
    <svg aria-hidden="true" viewBox="0 0 180 120" className="pointer-events-none absolute right-6 top-2 hidden h-28 w-44 text-[var(--fl-secondary)] opacity-20 lg:block" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M20 105 C 65 88, 105 58, 155 18" />
      <path d="M72 78 C 58 62, 58 46, 74 36 C 86 48, 86 64, 72 78 Z" />
      <path d="M108 55 C 122 40, 140 42, 150 56 C 134 66, 118 66, 108 55 Z" />
      <path d="M132 34 C 126 20, 134 10, 148 8 C 152 22, 144 32, 132 34 Z" />
    </svg>
  );
}

function Banner({ showEmptyHint }: { showEmptyHint?: boolean }) {
  return (
    <section aria-labelledby="dash-banner-heading" className="dash-panel relative overflow-hidden p-6 sm:p-8">
      <BotanicalAccent />
      <div className="relative flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div className="flex max-w-2xl flex-col gap-1">
          <p className="dash-eyebrow">Ringkasan dapur · Data perangkat ini</p>
          <h1 id="dash-banner-heading" className="text-balance text-3xl font-bold leading-tight tracking-tight text-[var(--fl-ink)] sm:text-4xl">
            Jaga dapur tetap segar, kurangi makanan terbuang.
          </h1>
          <p className="text-pretty text-sm leading-6 text-[var(--fl-ink-soft)] sm:text-base">
            Pantau persediaan aktif, kenali item yang mendekati batas tersedianya, dan tentukan urutan pemakaian berikutnya dari data yang Anda catat sendiri.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link href="/food-check" className="dash-btn dash-btn-secondary">Periksa kesegaran foto</Link>
          <Link href="/inventory" className="dash-btn dash-btn-primary">Tambah makanan</Link>
        </div>
      </div>
      {showEmptyHint ? (
        <p className="relative mt-4 text-sm text-[var(--fl-ink-soft)]">Inventory Anda masih kosong. Tambahkan makanan pertama untuk mengisi ringkasan di bawah ini.</p>
      ) : null}
    </section>
  );
}

function MetricStrip({ data }: { data: DashboardViewData }) {
  const m = data.metrics;
  return (
    <dl className="dash-card grid grid-cols-1 divide-y md:grid-cols-3 md:divide-x md:divide-y-0 [&>div]:border-[var(--fl-line)]">
      <div className="flex items-center justify-between gap-3 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--fl-ink-soft)]">Total item aktif</dt>
          <dd className="dash-num text-3xl font-bold tracking-tight text-[var(--fl-ink)]">{m.totalItems}</dd>
        </div>
        <span className="dash-chip dash-chip-neutral">{m.categoryCount} kategori</span>
      </div>
      <div className="flex items-center justify-between gap-3 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--fl-ink-soft)]">Mendekati batas tersedia</dt>
          <dd className="dash-num text-3xl font-bold tracking-tight text-[var(--fl-warning)]">{m.expiringSoon}</dd>
        </div>
        <span className="dash-chip dash-chip-warn">Dalam 3 hari</span>
      </div>
      <div className="flex items-center justify-between gap-3 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--fl-ink-soft)]">Perlu perhatian</dt>
          <dd className="dash-num text-3xl font-bold tracking-tight text-[var(--fl-primary)]">{m.expired}</dd>
        </div>
        <span className="dash-chip dash-chip-brand">Periksa atau gunakan</span>
      </div>
    </dl>
  );
}

function RecentTable({ rows }: { rows: DashboardRecentRow[] }) {
  return (
    <section aria-labelledby="dash-recent-heading" className="dash-card overflow-hidden">
      <div className="flex flex-col gap-3 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 id="dash-recent-heading" className="text-lg font-bold tracking-tight text-[var(--fl-ink)]">Terakhir ditambahkan</h2>
            <span className="text-xs text-[var(--fl-ink-soft)]">Dari Inventory perangkat ini</span>
          </div>
          <Link href="/inventory" className="text-sm font-semibold text-[var(--fl-primary)] underline-offset-2 hover:underline">Buka Inventory</Link>
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-[var(--fl-ink-soft)]">Belum ada item yang bisa ditampilkan.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="dash-table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Kategori</th>
                  <th scope="col">Jumlah</th>
                  <th scope="col">Perkiraan jendela</th>
                  <th scope="col" className="dash-num">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const chip = LEVEL_CHIP[row.level];
                  return (
                    <tr key={row.id}>
                      <td className="font-medium text-[var(--fl-ink)]">{row.name}</td>
                      <td className="text-[var(--fl-ink-soft)]">{row.categoryLabel}</td>
                      <td className="dash-num text-[var(--fl-ink-soft)]">{row.quantityText}</td>
                      <td className="dash-num text-[var(--fl-ink-soft)]">{row.windowLabel}</td>
                      <td className="dash-num"><span className={chip.className}>{chip.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function IntelligenceSection({ data }: { data: DashboardViewData }) {
  return (
    <section aria-labelledby="dash-intel-heading" className="dash-card flex flex-col gap-4 p-5 sm:p-6">
      <header className="flex flex-col gap-1">
        <h2 id="dash-intel-heading" className="text-xl font-bold tracking-tight text-[var(--fl-ink)]">Komposisi dan risiko persediaan</h2>
        <p className="text-sm text-[var(--fl-ink-soft)]">Dihitung langsung dari item yang Anda catat, tanpa AI dan tanpa data contoh.</p>
      </header>
      {data.categories.length === 0 ? (
        <p className="text-sm text-[var(--fl-ink-soft)]">Belum ada kategori untuk ditampilkan.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.categories.slice(0, 5).map((c) => (
            <li key={c.label}>
              <div className="mb-1 flex justify-between gap-3 text-sm">
                <span className="text-[var(--fl-ink)]">{c.label}</span>
                <span className="dash-num font-semibold text-[var(--fl-ink)]">{c.count} item · {c.percent}%</span>
              </div>
              <div className="dash-bar-track"><div className="dash-bar-fill" style={{ width: `${Math.max(3, c.percent)}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
      <div className="dash-panel p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--fl-tertiary)]">Catatan pola saat ini</p>
        <p className="mt-1 text-sm leading-6 text-[var(--fl-ink)]">{data.riskPatternNote}</p>
      </div>
      <div>
        <h3 className="text-sm font-bold text-[var(--fl-ink)]">Surplus berisiko per satuan</h3>
        {data.atRiskByUnit.length === 0 ? (
          <p className="mt-1 text-sm text-[var(--fl-ink-soft)]">Tidak ada item di dalam jendela risiko 3 hari, termasuk yang sudah lewat batas.</p>
        ) : (
          <ul className="mt-2 divide-y divide-[var(--fl-line)] text-sm">
            {data.atRiskByUnit.map((u) => (
              <li key={u.unit} className="flex items-center justify-between gap-3 py-2">
                <span className="text-[var(--fl-ink)]">{u.unit}</span>
                <span className="dash-num text-[var(--fl-ink-soft)]">{u.quantity} {u.unit} · {u.count} item</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function PrioritySection({ cards }: { cards: DashboardPriorityCard[] }) {
  return (
    <section aria-labelledby="dash-prio-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 id="dash-prio-heading" className="text-lg font-bold tracking-tight text-[var(--fl-ink)]">Prioritas tindakan</h2>
        {cards.length > 0 && <span className="dash-chip dash-chip-brand">{cards.length} teratas</span>}
      </div>
      {cards.length === 0 ? (
        <p className="text-sm text-[var(--fl-ink-soft)]">Belum ada prioritas karena Inventory masih kosong.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {cards.map((card) => (
            <article key={card.id} className="dash-card flex flex-col gap-2 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold text-[var(--fl-ink)]">{card.name}</h3>
                <span className={`${PRIORITY_CHIP[card.level]} shrink-0`}>{PRIORITY_LABEL[card.level]}</span>
              </div>
              <p className="text-sm leading-6 text-[var(--fl-ink-soft)]">{card.reason}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link href="/insights" className="dash-btn dash-btn-secondary flex-1">Lihat prioritas lengkap</Link>
                <Link href="/inventory" className="dash-btn dash-btn-secondary flex-1">Kelola di Inventory</Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function LoadingDashboard() {
  // Placeholder bentuk sama dengan section nyata; aria-busy memberi sinyal ke pembaca layar.
  return (
    <div className="flex flex-col gap-6" aria-busy="true" role="status" aria-label="Memuat ringkasan dashboard">
      <div className="dash-panel h-28 animate-pulse" />
      <div className="dash-card h-24 animate-pulse" />
      <div className="dash-card h-64 animate-pulse" />
    </div>
  );
}

export function DashboardView() {
  const [state, setState] = useState<DashboardState>({ status: "loading" });

  useEffect(() => {
    const result = loadInventory();
    const today = toLocalDateString(new Date());
    // eslint-disable-next-line react-hooks/set-state-in-effect -- LocalStorage hanya dibaca setelah mount.
    setState(result.ok ? { status: "ready", data: buildDashboardView(result.items, today) } : { status: "unavailable" });
  }, []);

  return (
    <div className="flex w-full flex-col gap-6">
      {state.status === "loading" && (
        <>
          <Banner />
          <LoadingDashboard />
        </>
      )}
      {state.status === "unavailable" && (
        <>
          <Banner />
          <div role="alert" className="status-alert text-sm leading-6">
            Data inventory lokal tidak dapat dibaca. Periksa pengaturan penyimpanan browser, lalu muat ulang halaman. Anda tetap bisa membuka Food Check dan AI Assistant dari menu navigasi.
          </div>
        </>
      )}
      {state.status === "ready" && (
        <>
          <Banner showEmptyHint={state.data.metrics.totalItems === 0} />
          <MetricStrip data={state.data} />
          {state.data.metrics.totalItems === 0 ? (
            <div className="space-y-3">
              <EmptyState title="Belum ada makanan tercatat" message="Tambahkan makanan pertama Anda di Inventory. Ringkasan, prioritas, dan komposisi kategori akan terisi otomatis dari data tersebut." />
              <p className="text-center text-sm"><Link href="/inventory" className="font-semibold text-[var(--fl-primary)] underline-offset-2 hover:underline">Buka Inventory</Link></p>
            </div>
          ) : (
            <>
              <RecentTable rows={state.data.recentRows} />
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7"><IntelligenceSection data={state.data} /></div>
                <div className="lg:col-span-5"><PrioritySection cards={state.data.priorityCards} /></div>
              </div>
            </>
          )}
          <p className="text-xs text-[var(--fl-ink-soft)]">Semua angka pada halaman ini dihitung langsung dari Inventory di perangkat ini. FoodLoop tidak menyimpan riwayat, sehingga tidak ada tren antar minggu yang bisa ditampilkan.</p>
        </>
      )}
    </div>
  );
}
