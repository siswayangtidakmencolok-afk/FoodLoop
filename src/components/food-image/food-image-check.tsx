"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ACCEPTED_TYPES, FOLLOW_UP_QUESTIONS, MAX_IMAGE_BYTES, needsPhysicalCheck, type FoodImageAnalysis, type FoodImageResponse } from "@/lib/food-image";
import type { FoodVisionClass, FoodVisionPrediction, FoodVisionResult } from "@/lib/food-vision-client";

type State =
  | { status: "empty" }
  | { status: "selected" }
  | { status: "analyzing" }
  | { status: "error"; message: string }
  | { status: "done"; analysis: FoodImageAnalysis; model: string };

type VisionState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; prediction: FoodVisionPrediction };

const CLASS_LABEL: Record<FoodVisionClass, string> = {
  fresh: "Segar (fresh)",
  semi_fresh: "Setengah segar (semi_fresh)",
  rotten: "Busuk / rusak (rotten)",
};
const UNCERTAINTY_LABEL = { low: "Rendah", medium: "Sedang", high: "Tinggi" } as const;

const muted = "text-sm text-[var(--muted)]";
const LEVEL_LABEL = { rendah: "Rendah", sedang: "Sedang", tinggi: "Tinggi" } as const;

function List({ title, entries }: { title: string; entries: string[] }) {
  if (entries.length === 0) return null;
  return <section><h3 className="text-sm font-bold">{title}</h3><ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{entries.map((e, i) => <li key={i}>{e}</li>)}</ul></section>;
}

function SafetyNotice() {
  return (
    <div className="status-alert text-sm">
      <p className="font-semibold">Penting: foto tidak dapat membuktikan makanan aman dimakan.</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li>Bakteri, racun, dan kontaminasi umumnya tidak terlihat di foto.</li>
        <li>Bau, suhu penyimpanan, lama penyimpanan, dan riwayat penanganan juga menentukan keamanan.</li>
        <li>Jangan mencicipi makanan untuk menguji keamanannya. Jika ragu, jangan dikonsumsi.</li>
      </ul>
    </div>
  );
}

export function FoodImageCheck() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<State>({ status: "empty" });
  const [visionState, setVisionState] = useState<VisionState>({ status: "idle" });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!next) return;
    if (!(ACCEPTED_TYPES as readonly string[]).includes(next.type)) {
      setState({ status: "error", message: "Format foto harus JPG, PNG, atau WebP." });
      return;
    }
    if (next.size > MAX_IMAGE_BYTES) {
      setState({ status: "error", message: "Ukuran foto maksimal 4 MB. Gunakan foto yang lebih kecil." });
      return;
    }
    setFile(next);
    setPreview(URL.createObjectURL(next));
    setState({ status: "selected" });
    setVisionState({ status: "idle" });
  }

  function clear() {
    setFile(null);
    setPreview(null);
    setState({ status: "empty" });
    setVisionState({ status: "idle" });
  }

  async function analyze() {
    if (!file) return;
    setState({ status: "analyzing" });
    try {
      const form = new FormData();
      form.append("image", file);
      const response = await fetch("/api/food-image/analyze", { method: "POST", body: form });
      const data = (await response.json()) as FoodImageResponse;
      setState(data.ok ? { status: "done", analysis: data.analysis, model: data.model } : { status: "error", message: data.message });
    } catch {
      setState({ status: "error", message: "Tidak dapat menghubungi server FoodLoop. Periksa koneksi lalu coba lagi." });
    }
  }

  async function classifyV3() {
    if (!file) return;
    setVisionState({ status: "loading" });
    try {
      const form = new FormData();
      form.append("image", file);
      const response = await fetch("/api/food-vision/predict", { method: "POST", body: form });
      const data = (await response.json()) as FoodVisionResult;
      setVisionState(data.ok ? { status: "done", prediction: data.prediction } : { status: "error", message: data.message });
    } catch {
      setVisionState({ status: "error", message: "Tidak dapat menghubungi layanan Food Vision V3." });
    }
  }

  const busy = state.status === "analyzing" || visionState.status === "loading";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[.9fr_1.1fr]">
      <section className="surface-card space-y-4" aria-labelledby="photo-heading">
        <div>
          <h2 id="photo-heading" className="text-lg font-bold">1. Pilih foto makanan</h2>
          <p className={`mt-1 ${muted}`}>Satu jenis makanan per foto, pencahayaan cukup, dan dari jarak dekat. JPG, PNG, atau WebP, maksimal 4 MB. Foto tidak disimpan oleh FoodLoop.</p>
        </div>
        <input ref={inputRef} id="food-photo" type="file" accept={ACCEPTED_TYPES.join(",")} capture="environment" className="sr-only" onChange={choose} />
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- pratinjau blob lokal, bukan aset yang dioptimalkan.
          <img src={preview} alt="Pratinjau foto makanan yang dipilih" className="max-h-80 w-full rounded-xl border border-[var(--line)] object-contain" />
        ) : (
          <label htmlFor="food-photo" className="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[var(--line)] p-6 text-center text-sm text-[var(--muted)] hover:border-[var(--accent)]">
            <span className="font-semibold text-[var(--foreground)]">Ketuk untuk memilih atau memotret</span>
            <span className="mt-1">Belum ada foto dipilih</span>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          {file && <button type="button" className="button-primary" disabled={busy} onClick={analyze}>{state.status === "analyzing" ? "Menganalisis…" : "Analisis foto"}</button>}
          {file && <button type="button" className="button-secondary" disabled={busy} onClick={classifyV3}>{visionState.status === "loading" ? "Mengklasifikasi…" : "Klasifikasi V3 (ONNX)"}</button>}
          {file && <button type="button" className="button-secondary" disabled={busy} onClick={() => inputRef.current?.click()}>Ganti foto</button>}
          {file && <button type="button" className="button-secondary" disabled={busy} onClick={clear}>Hapus foto</button>}
        </div>
      </section>

      <section className="space-y-4" aria-live="polite">
        <SafetyNotice />
        {visionState.status === "loading" && <p role="status" className="surface-card text-sm text-[var(--muted)]">Model Food Vision V3 (ONNX) sedang memproses foto…</p>}
        {visionState.status === "error" && <div role="alert" className="status-danger text-sm"><p className="font-semibold">Klasifikasi Food Vision V3 tidak tersedia</p><p className="mt-1">{visionState.message} Anda tetap dapat menggunakan Analisis foto (AI).</p></div>}
        {visionState.status === "done" && (
          <article className="surface-card space-y-3" aria-labelledby="vision-v3-result">
            <p className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#9a3412]">
              Model CV · {visionState.prediction.model_version} · {visionState.prediction.inference_time_ms} ms
            </p>
            <h2 id="vision-v3-result" className="text-lg font-bold">{CLASS_LABEL[visionState.prediction.predicted_class]}</h2>
            <p className="text-sm">
              <span className="font-semibold">Skor mentah (belum dikalibrasi):</span> {(visionState.prediction.raw_confidence * 100).toFixed(1)}% ·{" "}
              <span className="font-semibold">Ketidakpastian:</span> {UNCERTAINTY_LABEL[visionState.prediction.uncertainty_status]}
            </p>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-lg border border-[var(--line)] p-2">Fresh: {(visionState.prediction.class_scores.fresh * 100).toFixed(1)}%</div>
              <div className="rounded-lg border border-[var(--line)] p-2">Semi-Fresh: {(visionState.prediction.class_scores.semi_fresh * 100).toFixed(1)}%</div>
              <div className="rounded-lg border border-[var(--line)] p-2">Rotten: {(visionState.prediction.class_scores.rotten * 100).toFixed(1)}%</div>
            </div>
            <p className="text-xs text-[var(--muted)]">{visionState.prediction.confidence_note}</p>
          </article>
        )}
        {state.status === "empty" && <div className="surface-card"><p className="text-sm font-semibold">Belum ada hasil</p><p className={`mt-1 ${muted}`}>Pilih foto, lalu tekan “Analisis foto”.</p></div>}
        {state.status === "selected" && <div className="surface-card"><p className="text-sm font-semibold">Foto siap dianalisis</p><p className={`mt-1 ${muted}`}>Tekan “Analisis foto” untuk melihat penjelasan kondisi visualnya.</p></div>}
        {busy && <p role="status" className="surface-card text-sm text-[var(--muted)]">AI sedang mengamati foto…</p>}
        {state.status === "error" && <div role="alert" className="status-danger text-sm"><p>{state.message}</p><p className="mt-1">Coba foto lain atau ulangi beberapa saat lagi. Fitur FoodLoop lain tetap dapat digunakan.</p></div>}
        {state.status === "done" && (
          <article className="surface-card space-y-5" aria-labelledby="photo-result">
            <div>
              <p className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#9a3412]">✦ Dihasilkan AI · {state.model}</p>
              <h2 id="photo-result" className="mt-3 text-xl font-bold">{state.analysis.is_food ? state.analysis.food_identification : "Foto tampaknya bukan makanan"}</h2>
              <p className="mt-2 text-sm leading-6"><span className="font-semibold">Kondisi yang tampak:</span> {state.analysis.visible_condition}</p>
              <p className={`mt-2 ${muted}`}><span className="font-semibold text-[var(--foreground)]">Tingkat keyakinan AI: {LEVEL_LABEL[state.analysis.confidence_or_uncertainty.level]}.</span> {state.analysis.confidence_or_uncertainty.reason}</p>
            </div>
            <List title="Yang terlihat di foto" entries={state.analysis.visual_indicators} />
            <List title="Kemungkinan masalah (belum pasti)" entries={state.analysis.possible_concerns} />
            <List title="Yang tidak dapat dipastikan dari foto" entries={state.analysis.limitations} />
            <section>
              <h3 className="text-sm font-bold">Pertanyaan untuk Anda periksa sendiri</h3>
              <p className={`mt-1 ${muted}`}>Hal-hal ini tidak terlihat di foto, tetapi sering lebih menentukan.</p>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{FOLLOW_UP_QUESTIONS.map((q) => <li key={q}>{q}</li>)}</ul>
            </section>
            <List title="Langkah selanjutnya" entries={state.analysis.recommended_action} />
            {needsPhysicalCheck(state.analysis) && (
              <div role="note" className="status-alert text-sm leading-6">
                <p className="font-semibold">Perlu pemeriksaan langsung.</p>
                <p>Hasil foto ini belum cukup untuk memutuskan. Periksa makanan secara langsung tanpa mencicipi. Jika makanan akan dibagikan atau dijual, ikuti pedoman keamanan pangan resmi atau tanyakan kepada petugas yang kompeten. Jika ragu, jangan dikonsumsi.</p>
              </div>
            )}
            <p className="border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">Ini pengamatan visual oleh AI, bukan hasil uji laboratorium. Akurasinya belum diukur dengan dataset uji.</p>
          </article>
        )}
      </section>
    </div>
  );
}
