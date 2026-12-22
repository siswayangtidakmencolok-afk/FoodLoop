"use client";
// FoodLoop AI Workspace: satu percakapan untuk dua kemampuan yang sudah ada di server.
// - Pertanyaan bebas  → POST /api/knowledge/ask  (Flowise RAG; ringkasan Inventory opsional dihitung server).
// - "Analisis surplus" → POST /api/assistant/explain (LiteLLM → Ariaseta; fakta dihitung kode, jawaban divalidasi).
// Tidak ada jawaban buatan di browser: setiap balasan AI berasal dari salah satu API di atas.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { DataUsed } from "@/components/assistant/surplus-explainer";
import { Markdown } from "@/components/assistant/markdown";
import { QUESTION_MAX, QUESTION_MIN, type AppDataSummary, type KnowledgeResponse, type KnowledgeSource } from "@/lib/flowise";
import { computeInsights, EXPIRING_SOON_DAYS, toLocalDateString } from "@/lib/insights";
import type { FoodItem } from "@/lib/inventory";
import { loadInventory } from "@/lib/inventory-storage";
import { knowledgeCoverage, type KnowledgeCoverage } from "@/lib/knowledge-coverage";
import type { ExplainerFacts, ExplainResponse, SurplusExplanation } from "@/lib/surplus-explainer";

type Turn =
  | { role: "user"; text: string; note?: string }
  | { role: "knowledge"; text: string; sources: KnowledgeSource[]; appData: AppDataSummary | null }
  | { role: "surplus"; explanation: SurplusExplanation; facts: ExplainerFacts; model: string }
  | { role: "error"; text: string };

type Conversation = { chatId: string | null; turns: Turn[] };

const STORAGE_KEY = "foodloop.assistant.conversation.v2";
const EMPTY: Conversation = { chatId: null, turns: [] };
const SUGGESTIONS = [
  "Bagaimana cara memprioritaskan makanan surplus?",
  "Item mana yang perlu saya tangani lebih dulu?",
  "Bagaimana cara mengurangi makanan terbuang di usaha saya?",
  "Apa kata panduan FoodLoop tentang penyimpanan makanan?",
];
const NETWORK_ERROR = "Tidak dapat menghubungi server FoodLoop. Periksa koneksi lalu coba lagi.";

function isConversation(value: unknown): value is Conversation {
  return typeof value === "object" && value !== null && Array.isArray((value as Conversation).turns);
}

function loadConversation(): Conversation {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const data: unknown = raw ? JSON.parse(raw) : null;
    return isConversation(data) ? data : EMPTY;
  } catch {
    return EMPTY;
  }
}

function saveConversation(c: Conversation) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(c));
  } catch {
    // Tanpa sessionStorage percakapan tetap berjalan, hanya tidak bertahan setelah reload.
  }
}

function AiBadge({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[#9a3412]">✦ {children}</span>;
}

function AiShell({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <article className="flex gap-3">
      <span aria-hidden="true" className="mt-1 grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-xs font-bold text-white">AI</span>
      <div className="min-w-0 flex-1 space-y-3">
        <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">FoodLoop AI</span>{label}</div>
        {children}
      </div>
    </article>
  );
}

function AppDataNote({ data }: { data: AppDataSummary }) {
  const units = data.quantityByUnit.map((u) => `${u.quantity} ${u.unit}`).join(", ");
  return (
    <p className="rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-xs leading-5 text-[var(--muted)]">
      <span className="font-semibold text-[var(--foreground)]">Data Inventory yang dipakai</span> (dihitung FoodLoop, bukan AI, per {data.today}): {data.totalItems} item{units ? ` (${units})` : ""} · {data.expiringSoon} batas tersedia ≤ {EXPIRING_SOON_DAYS} hari · {data.expired} sudah lewat · {data.withoutDate} tanpa tanggal.
    </p>
  );
}

const COVERAGE_BADGE: Record<KnowledgeCoverage, string> = {
  documents: "Berdasarkan dokumen FoodLoop",
  not_covered: "Dokumen tidak memuat jawaban",
  none: "Tanpa dokumen FoodLoop",
};

function Sources({ sources, coverage }: { sources: KnowledgeSource[]; coverage: KnowledgeCoverage }) {
  if (coverage === "not_covered")
    return (
      <details className="status-alert text-sm leading-6">
        <summary className="cursor-pointer font-semibold">Dokumen FoodLoop tidak memuat jawaban ini</summary>
        <p className="mt-1">Pencarian menemukan {sources.length} potongan dokumen, tetapi isinya tidak menjawab pertanyaan Anda. Bagian yang ditandai &quot;pengetahuan umum&quot; <strong>bukan</strong> dari dokumen FoodLoop.</p>
        <ol className="mt-2 space-y-2 text-[var(--muted)]">
          {sources.map((s, i) => (
            <li key={i}>{s.title}{s.page !== null ? ` · halaman ${s.page}` : ""}: “{s.excerpt}”</li>
          ))}
        </ol>
      </details>
    );
  if (coverage === "none")
    return (
      <div className="status-alert text-sm leading-6">
        <p className="font-semibold">Tidak ditemukan dokumen FoodLoop yang relevan.</p>
        <p>Jawaban ini <strong>bukan</strong> dari basis pengetahuan FoodLoop. Anggap sebagai penjelasan umum AI, kecuali angka yang berasal dari data Inventory Anda.</p>
      </div>
    );
  return (
    <details className="rounded-xl border border-[var(--line)] bg-white">
      <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">Sumber dari dokumen FoodLoop ({sources.length})</summary>
      <ol className="space-y-2 border-t border-[var(--line)] p-3 text-sm">
        {sources.map((s, i) => (
          <li key={i}>
            <p className="font-semibold">{s.title}{s.page !== null ? ` · halaman ${s.page}` : ""}</p>
            <p className="mt-0.5 text-[var(--muted)]">“{s.excerpt}”</p>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Section({ title, hint, items }: { title: string; hint: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h4 className="text-sm font-bold">{title} <span className="font-normal text-[var(--muted)]">· {hint}</span></h4>
      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[0.95rem] leading-7">{items.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </section>
  );
}

function TurnView({ turn }: { turn: Turn }) {
  if (turn.role === "user")
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--accent)] px-4 py-2.5 text-[0.95rem] leading-6 text-white">
          <p className="sr-only">Anda:</p>
          <p className="whitespace-pre-line">{turn.text}</p>
          {turn.note && <p className="mt-1 text-xs text-orange-100">{turn.note}</p>}
        </div>
      </div>
    );
  if (turn.role === "error")
    return (
      <div role="alert" className="status-danger text-sm leading-6">
        <p className="font-semibold">{turn.text}</p>
        <p>Inventory, Waste Insights, dan Reports tetap dapat digunakan. Anda bisa mencoba mengirim lagi.</p>
      </div>
    );
  if (turn.role === "knowledge") {
    const coverage = knowledgeCoverage(turn.text, turn.sources.length);
    return (
      <AiShell label={<AiBadge>{COVERAGE_BADGE[coverage]}</AiBadge>}>
        {turn.appData && <AppDataNote data={turn.appData} />}
        <div className="rounded-2xl rounded-tl-md border border-[var(--line)] bg-white px-4 py-3"><Markdown text={turn.text} /></div>
        <Sources sources={turn.sources} coverage={coverage} />
      </AiShell>
    );
  }
  const e = turn.explanation;
  return (
    <AiShell label={<AiBadge>Analisis surplus · {turn.model}</AiBadge>}>
      <div className="space-y-4 rounded-2xl rounded-tl-md border border-[var(--line)] bg-white px-4 py-3">
        <p className="text-[0.95rem] leading-7">{e.summary}</p>
        <Section title="Fakta dari data Anda" hint="dihitung aplikasi" items={e.observations} />
        <Section title="Potensi risiko" hint="interpretasi AI" items={e.risks} />
        <Section title="Tindakan yang disarankan" hint="rekomendasi AI" items={e.suggestions} />
        <Section title="Keterbatasan" hint="yang tidak bisa disimpulkan" items={e.limitations} />
        <DataUsed facts={turn.facts} />
      </div>
    </AiShell>
  );
}

export function AssistantWorkspace() {
  const [conversation, setConversation] = useState<Conversation>(EMPTY);
  const [items, setItems] = useState<FoodItem[] | null>(null);
  const [question, setQuestion] = useState("");
  const [useData, setUseData] = useState(true);
  const [pending, setPending] = useState<null | "knowledge" | "surplus">(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const inventory = loadInventory();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage & LocalStorage dibaca setelah mount.
    setConversation(loadConversation());
    setItems(inventory.ok ? inventory.items : []);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [conversation.turns.length, pending]);

  const today = toLocalDateString(new Date());
  const insights = useMemo(() => (items ? computeInsights(items, today) : null), [items, today]);
  const hasItems = (items?.length ?? 0) > 0;
  const withData = useData && hasItems;
  const trimmed = question.trim();
  const busy = pending !== null;

  function update(next: Conversation) {
    setConversation(next);
    saveConversation(next);
  }

  async function ask(text: string) {
    const q = text.trim();
    if (q.length < QUESTION_MIN || q.length > QUESTION_MAX || busy) return;
    const asked: Conversation = { ...conversation, turns: [...conversation.turns, { role: "user", text: q, note: withData ? "+ ringkasan data Inventory" : undefined }] };
    update(asked);
    setQuestion("");
    setPending("knowledge");
    try {
      const response = await fetch("/api/knowledge/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q, chatId: conversation.chatId ?? undefined, inventory: withData ? { items, today } : undefined }),
      });
      const data = (await response.json()) as KnowledgeResponse;
      update(data.ok
        ? { chatId: data.chatId, turns: [...asked.turns, { role: "knowledge", text: data.answer, sources: data.sources, appData: data.appData }] }
        : { ...asked, turns: [...asked.turns, { role: "error", text: data.message }] });
    } catch {
      update({ ...asked, turns: [...asked.turns, { role: "error", text: NETWORK_ERROR }] });
    } finally {
      setPending(null);
      inputRef.current?.focus();
    }
  }

  async function analyzeSurplus() {
    if (!hasItems || busy || !items) return;
    const asked: Conversation = { ...conversation, turns: [...conversation.turns, { role: "user", text: "Analisis surplus saya", note: `${items.length} item Inventory dikirim` }] };
    update(asked);
    setPending("surplus");
    try {
      const response = await fetch("/api/assistant/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, today }),
      });
      const data = (await response.json()) as ExplainResponse;
      update({ ...asked, turns: [...asked.turns, data.ok
        ? { role: "surplus", explanation: data.explanation, facts: data.facts, model: data.model }
        : { role: "error", text: data.message }] });
    } catch {
      update({ ...asked, turns: [...asked.turns, { role: "error", text: NETWORK_ERROR }] });
    } finally {
      setPending(null);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter mengirim, Shift+Enter baris baru; jangan kirim saat IME masih menyusun teks.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void ask(question);
    }
  }

  const empty = conversation.turns.length === 0;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-labelledby="workspace-title" className="flex min-h-[32rem] flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_8px_28px_rgba(63,45,26,.04)] lg:h-[calc(100vh-11rem)]">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-10 place-items-center rounded-xl bg-[var(--accent)] text-sm font-bold text-white">FL</span>
            <div>
              <h1 id="workspace-title" className="text-lg font-bold tracking-tight">FoodLoop AI</h1>
              <p className="text-sm text-[var(--muted)]">Asisten untuk memahami persediaan dan surplus makanan Anda</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="button-secondary" disabled={!hasItems || busy} onClick={analyzeSurplus} title={hasItems ? undefined : "Tambahkan makanan di Inventory terlebih dahulu"}>Analisis surplus saya</button>
            <button type="button" className="button-secondary" disabled={empty || busy} onClick={() => update(EMPTY)}>Percakapan baru</button>
          </div>
        </header>

        <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-busy={busy}>
          {empty && !busy && (
            <div className="mx-auto max-w-xl py-4 text-center">
              <p className="text-xl font-bold tracking-tight">Halo! Apa yang ingin Anda ketahui?</p>
              <p className="mt-2 text-[0.95rem] leading-7 text-[var(--muted)]">
                Saya bisa menjawab pertanyaan dari dokumen panduan FoodLoop dan menjelaskan data Inventory Anda dengan bahasa sederhana. Angka dan tanggal selalu dihitung oleh aplikasi, bukan ditebak AI.
              </p>
              <ul className="mt-5 grid gap-2 text-left sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <li key={s}><button type="button" className="h-full w-full rounded-xl border border-[var(--line)] bg-white px-3 py-2.5 text-left text-sm leading-5 hover:border-[var(--accent)] hover:bg-[#fffaf5]" onClick={() => void ask(s)}>{s}</button></li>
                ))}
              </ul>
              {hasItems && <button type="button" className="button-primary mt-4" onClick={analyzeSurplus}>Analisis surplus dari {items?.length} item saya</button>}
            </div>
          )}
          {conversation.turns.map((turn, i) => <TurnView key={i} turn={turn} />)}
          {busy && (
            <div role="status" className="flex items-center gap-3 text-sm text-[var(--muted)]">
              <span aria-hidden="true" className="grid size-8 place-items-center rounded-full bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]">AI</span>
              {pending === "surplus" ? "Menyusun penjelasan dari data Inventory Anda…" : "Mencari di dokumen FoodLoop dan menyusun jawaban… (bisa hingga satu menit)"}
            </div>
          )}
        </div>

        <form onSubmit={submit} className="border-t border-[var(--line)] bg-[#fffdfa] px-4 py-3 sm:px-5">
          <label htmlFor="assistant-input" className="sr-only">Tulis pertanyaan</label>
          <div className="flex items-end gap-2 rounded-2xl border border-[#d8cec1] bg-white p-2 focus-within:border-[var(--accent)] focus-within:outline focus-within:outline-3 focus-within:outline-[rgba(194,65,12,.12)]">
            <textarea
              ref={inputRef}
              id="assistant-input"
              rows={2}
              maxLength={QUESTION_MAX}
              value={question}
              disabled={busy}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={empty ? "Tanyakan sesuatu tentang pengelolaan makanan…" : "Tulis pertanyaan lanjutan…"}
              aria-describedby="assistant-hint"
              className="max-h-40 min-h-11 flex-1 resize-y border-0 bg-transparent px-2 py-1.5 text-[0.95rem] leading-6 outline-none"
            />
            <button type="submit" className="button-primary shrink-0" disabled={busy || trimmed.length < QUESTION_MIN}>{busy ? "Menunggu…" : "Kirim"}</button>
          </div>
          <div id="assistant-hint" className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={useData} disabled={!hasItems || busy} onChange={(e) => setUseData(e.target.checked)} />
              Sertakan ringkasan data Inventory saya{hasItems ? ` (${items?.length} item)` : " (Inventory masih kosong)"}
            </label>
            <span>Enter untuk kirim · Shift+Enter baris baru · {trimmed.length}/{QUESTION_MAX}</span>
          </div>
        </form>
      </section>

      <aside className="space-y-4" aria-label="Konteks dan batasan">
        <section className="surface-card">
          <h2 className="text-sm font-bold">Data Anda saat ini</h2>
          <p className="mt-0.5 text-xs text-[var(--muted)]">Dihitung FoodLoop dari Inventory di perangkat ini.</p>
          {items === null ? <p className="mt-3 text-sm text-[var(--muted)]">Memuat…</p> : !insights || insights.totalItems === 0 ? (
            <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Inventory masih kosong. <Link href="/inventory" className="font-semibold text-[var(--accent)] underline">Tambahkan makanan</Link> agar AI dapat menjelaskan data Anda.</p>
          ) : (
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[var(--surface-muted)] p-2"><dt className="text-[0.7rem] text-[var(--muted)]">Item</dt><dd className="text-lg font-bold">{insights.totalItems}</dd></div>
              <div className="rounded-xl bg-amber-50 p-2"><dt className="text-[0.7rem] text-amber-800">≤ {EXPIRING_SOON_DAYS} hari</dt><dd className="text-lg font-bold text-amber-800">{insights.expiringSoon.length}</dd></div>
              <div className="rounded-xl bg-red-50 p-2"><dt className="text-[0.7rem] text-red-800">Lewat</dt><dd className="text-lg font-bold text-red-800">{insights.expired.length}</dd></div>
            </dl>
          )}
        </section>
        <section className="surface-card text-sm leading-6">
          <h2 className="font-bold">Yang perlu Anda ketahui</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-[var(--muted)]">
            <li>AI menjelaskan dan menyarankan; keputusan tetap di tangan Anda.</li>
            <li>Jawaban hanya dianggap dari dokumen FoodLoop bila sumbernya ditampilkan.</li>
            <li>AI tidak dapat memastikan makanan aman dimakan.</li>
            <li>Percakapan hanya disimpan di tab browser ini.</li>
          </ul>
        </section>
        <section className="surface-card text-sm leading-6">
          <h2 className="font-bold">Punya foto makanan?</h2>
          <p className="mt-1 text-[var(--muted)]">Gunakan Cek Foto untuk penjelasan kondisi yang terlihat. Foto tidak dapat membuktikan makanan aman.</p>
          <Link href="/food-check" className="mt-2 inline-block font-semibold text-[var(--accent)] underline">Buka Cek Foto</Link>
        </section>
      </aside>
    </div>
  );
}
