"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/empty-state";
import { toLocalDateString } from "@/lib/insights";
import type { FoodItem } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
import type { ExplainResponse, SurplusExplanation, ExplainerFacts } from "@/lib/surplus-explainer";

type State =
  | { status: "loading-data" }
  | { status: "storage-unavailable" }
  | { status: "empty" }
  | { status: "idle"; items: FoodItem[] }
  | { status: "requesting"; items: FoodItem[] }
  | { status: "error"; items: FoodItem[]; message: string }
  | { status: "done"; items: FoodItem[]; explanation: SurplusExplanation; facts: ExplainerFacts; model: string };

const muted = "text-sm text-zinc-600 dark:text-zinc-400";
const card = "rounded-lg border border-zinc-200 p-4 dark:border-zinc-800";

function List({ title, entries }: { title: string; entries: string[] }) {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
        {entries.map((entry, i) => (
          <li key={i}>{entry}</li>
        ))}
      </ul>
    </section>
  );
}

export function SurplusExplainer() {
  const [state, setState] = useState<State>({ status: "loading-data" });

  useEffect(() => {
    const result = loadInventory();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sinkronisasi satu kali dari LocalStorage
    setState(!result.ok ? { status: "storage-unavailable" } : result.items.length === 0 ? { status: "empty" } : { status: "idle", items: result.items });
  }, []);

  async function explain(items: FoodItem[]) {
    setState({ status: "requesting", items });
    try {
      const response = await fetch("/api/assistant/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, today: toLocalDateString(new Date()) }),
      });
      const data = (await response.json()) as ExplainResponse;
      setState(
        data.ok
          ? { status: "done", items, explanation: data.explanation, facts: data.facts, model: data.model }
          : { status: "error", items, message: data.message },
      );
    } catch {
      setState({ status: "error", items, message: "Tidak dapat menghubungi server FoodLoop. Periksa koneksi lalu coba lagi." });
    }
  }

  if (state.status === "loading-data") return <p className={muted}>Memuat data inventory…</p>;

  if (state.status === "storage-unavailable") {
    return (
      <p role="alert" className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
        Data inventory di perangkat ini tidak dapat dibaca, sehingga AI tidak dapat dijalankan.
      </p>
    );
  }

  if (state.status === "empty") {
    return (
      <div className="space-y-3">
        <EmptyState title="Belum ada data untuk dijelaskan" message="AI hanya menjelaskan data Inventory Anda. Tambahkan makanan terlebih dahulu." />
        <p className="text-center text-sm">
          <Link href="/inventory" className="text-emerald-700 underline dark:text-emerald-400">
            Buka Inventory
          </Link>
        </p>
      </div>
    );
  }

  const busy = state.status === "requesting";

  return (
    <div className="space-y-6">
      <div className={card}>
        <h2 className="font-medium">Penjelasan potensi surplus</h2>
        <p className={`mt-1 ${muted}`}>
          {state.items.length} item dari Inventory dan hasil Waste Insights akan dikirim ke Gemini untuk dijelaskan.
          Angka dihitung oleh FoodLoop, bukan oleh AI.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => explain(state.items)}
          className="mt-3 rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? "Meminta penjelasan…" : state.status === "idle" ? "Jelaskan potensi surplus" : "Jelaskan ulang"}
        </button>
      </div>

      {busy && (
        <p role="status" className={muted}>
          Gemini sedang menyusun penjelasan…
        </p>
      )}

      {state.status === "error" && (
        <div role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          <p>{state.message}</p>
          <p className="mt-1">
            Inventory dan{" "}
            <Link href="/insights" className="underline">
              Waste Insights
            </Link>{" "}
            tetap dapat digunakan tanpa AI.
          </p>
        </div>
      )}

      {state.status === "done" && (
        <article className={`${card} space-y-4`} aria-labelledby="ai-result-heading">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              Dihasilkan AI ({state.model})
            </p>
            <h2 id="ai-result-heading" className="mt-1 font-medium">
              Ringkasan
            </h2>
            <p className="mt-1 text-sm">{state.explanation.summary}</p>
          </div>
          <List title="Pengamatan" entries={state.explanation.observations} />
          <List title="Saran" entries={state.explanation.suggestions} />
          <List title="Keterbatasan" entries={state.explanation.limitations} />
          <p className={`border-t border-zinc-200 pt-3 text-xs dark:border-zinc-800 ${muted}`}>
            Data yang dipakai (dihitung FoodLoop per {state.facts.today}): {state.facts.totalItems} item,{" "}
            {state.facts.expiringSoon.length} habis dalam {state.facts.expiringSoonWindowDays} hari,{" "}
            {state.facts.expired.length} lewat tanggal. AI dapat keliru; ini bukan nasihat keamanan pangan resmi.
          </p>
        </article>
      )}
    </div>
  );
}
