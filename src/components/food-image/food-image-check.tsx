"use client";
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";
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
const UNCERTAINTY_PILL = { low: "fc-pill-success", medium: "fc-pill-warning", high: "fc-pill-danger" } as const;

const muted = "text-sm text-[var(--muted)]";
const LEVEL_LABEL = { rendah: "Rendah", sedang: "Sedang", tinggi: "Tinggi" } as const;
const LEVEL_PCT = { rendah: 34, sedang: 67, tinggi: 90 } as const;

const GUIDANCE = [
  { step: "01", title: "Didukung", body: "Buah dan sayur, utuh atau sudah dipotong." },
  { step: "02", title: "Pencahayaan", body: "Cahaya merata tanpa bayangan berat." },
  { step: "03", title: "Cakupan", body: "Hanya perkiraan kondisi permukaan." },
] as const;

function List({ title, entries }: { title: string; entries: string[] }) {
  if (entries.length === 0) return null;
  return <section><h3 className="text-sm font-bold">{title}</h3><ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{entries.map((entry, index) => <li key={index}>{entry}</li>)}</ul></section>;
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

function Icon({ name }: { name: "camera" | "upload" | "leaf" | "close" }) {
  const shared = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (name === "camera") {
    return (
      <svg {...shared}>
        <path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h1.1a2 2 0 0 0 1.7-.95l.35-.6A2 2 0 0 1 10.35 3.5h3.3a2 2 0 0 1 1.7.95l.35.6A2 2 0 0 0 17.4 6h1.1A2.5 2.5 0 0 1 21 8.5v8A2.5 2.5 0 0 1 18.5 19h-13A2.5 2.5 0 0 1 3 16.5z" />
        <circle cx="12" cy="12.5" r="3.4" />
      </svg>
    );
  }
  if (name === "upload") {
    return (
      <svg {...shared}>
        <path d="M12 16V4" />
        <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
        <path d="M4 15.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5" />
      </svg>
    );
  }
  if (name === "close") {
    return (
      <svg {...shared}>
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    );
  }
  return (
    <svg {...shared}>
      <path d="M4 20c0-8 5-14 16-16 0 11-6 16-13 16z" />
      <path d="M4 20c2-4 5-7 9-9" />
    </svg>
  );
}

export function FoodImageCheck() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"camera" | "upload">("camera");
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [state, setState] = useState<State>({ status: "empty" });
  const [visionState, setVisionState] = useState<VisionState>({ status: "idle" });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function acceptFile(next: File | null) {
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
    setMode("upload");
  }

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const next = event.target.files?.[0] ?? null;
    event.target.value = "";
    acceptFile(next);
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    acceptFile(event.dataTransfer.files?.[0] ?? null);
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

  async function classifyV3(attempt = 0): Promise<void> {
    if (!file) return;
    setVisionState({ status: "loading" });
    try {
      const form = new FormData();
      form.append("image", file);
      const response = await fetch("/api/food-vision/predict", { method: "POST", body: form });
      const data = (await response.json()) as FoodVisionResult;
      if (!data.ok && data.error === "warming_up" && attempt === 0) {
        // The wait happens in the browser, not inside the Vercel function, so a cold start
        // can never push the request past the function duration limit.
        const waitSeconds = Math.min(data.retryAfterSeconds ?? 20, 20);
        await new Promise((resolve) => setTimeout(resolve, waitSeconds * 1000));
        return classifyV3(1);
      }
      setVisionState(data.ok ? { status: "done", prediction: data.prediction } : { status: "error", message: data.message });
    } catch {
      setVisionState({ status: "error", message: "Tidak dapat menghubungi layanan Food Vision V3." });
    }
  }

  const busy = state.status === "analyzing" || visionState.status === "loading";
  const analysis = state.status === "done" ? state.analysis : null;

  return (
    <div className="food-check">
      <section className="fc-column fc-column-workspace" aria-labelledby="photo-heading">
        <article className="fc-card">
          <div>
            <h2 id="photo-heading" className="text-base font-bold">Pilih foto makanan</h2>
            <p className={`mt-1 ${muted}`}>Satu jenis makanan per foto, pencahayaan cukup, dan dari jarak dekat. JPG, PNG, atau WebP, maksimal 4 MB. Foto tidak disimpan oleh FoodLoop.</p>
          </div>

          <input ref={inputRef} id="food-photo" type="file" accept={ACCEPTED_TYPES.join(",")} capture="environment" className="sr-only" onChange={choose} />

          <div className="fc-tabs" role="tablist" aria-label="Metode input foto">
            <button
              type="button"
              role="tab"
              id="fc-tab-camera"
              className="fc-tab fc-tab-camera"
              aria-selected={mode === "camera"}
              aria-controls="fc-panel-camera"
              onClick={() => setMode("camera")}
            >
              <Icon name="camera" />
              <span className="ml-1.5">Kamera</span>
            </button>
            <button
              type="button"
              role="tab"
              id="fc-tab-upload"
              className="fc-tab fc-tab-upload"
              aria-selected={mode === "upload"}
              aria-controls="fc-panel-upload"
              onClick={() => setMode("upload")}
            >
              <Icon name="upload" />
              <span className="ml-1.5">Unggah</span>
            </button>
          </div>

          {mode === "camera" ? (
            <div id="fc-panel-camera" role="tabpanel" aria-labelledby="fc-tab-camera" className="fc-panel">
              <div className="fc-camera">
                <span aria-hidden="true" className="grid h-12 w-12 place-items-center rounded-full border border-[var(--line)] bg-white text-[var(--accent)]"><Icon name="camera" /></span>
                <p className="text-sm font-semibold text-[var(--foreground)]">Kamera perangkat</p>
                <p className={muted}>FoodLoop membuka kamera bawaan lewat pemilih foto milik perangkat.</p>
                <p className="text-xs text-[var(--muted)]">Bila kamera diblokir atau tidak tersedia, gunakan tab Unggah.</p>
              </div>
              <div className="fc-actions">
                <button type="button" className="button-primary fc-span" disabled={busy} onClick={() => inputRef.current?.click()}>Ambil foto</button>
                <button type="button" className="button-secondary fc-span" disabled={busy} onClick={() => setMode("upload")}>Pilih dari galeri</button>
              </div>
            </div>
          ) : (
            <div id="fc-panel-upload" role="tabpanel" aria-labelledby="fc-tab-upload" className="fc-panel">
              {preview ? (
                <div className="fc-viewport">
                  {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau blob lokal, bukan aset yang dioptimalkan. */}
                  <img src={preview} alt="Pratinjau foto makanan yang dipilih" />
                  <button type="button" className="fc-icon-button" aria-label="Hapus foto" disabled={busy} onClick={clear}><Icon name="close" /></button>
                  <span className="fc-caption">{file?.name ?? "foto-dipilih"}</span>
                </div>
              ) : (
                <div
                  className="fc-drop"
                  role="button"
                  tabIndex={0}
                  data-dragging={dragging}
                  onClick={() => inputRef.current?.click()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      inputRef.current?.click();
                    }
                  }}
                  onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={drop}
                >
                  <span className="font-semibold text-[var(--foreground)]">Letakkan foto buah atau sayur di sini</span>
                  <span>atau ketuk untuk memilih dari perangkat</span>
                  <span className="fc-pill fc-pill-neutral mt-1">JPG, PNG, WEBP &middot; hanya buah &amp; sayur</span>
                </div>
              )}
              <div className="fc-actions">
                <button type="button" className="button-secondary" disabled={busy} onClick={() => inputRef.current?.click()}>Ganti foto</button>
                <button type="button" className="button-primary" disabled={busy || !file} onClick={analyze}>
                  {state.status === "analyzing" ? "Menganalisis…" : "Analisis foto"}
                </button>
                {file && (
                  <button type="button" className="button-secondary fc-span" disabled={busy} onClick={() => void classifyV3()}>
                    {visionState.status === "loading" ? "Mengklasifikasi…" : "Klasifikasi Food Vision V3 (ONNX)"}
                  </button>
                )}
              </div>
            </div>
          )}
        </article>
      </section>

      <section className="fc-column" aria-label="Hasil analisis">
        <SafetyNotice />

        <div className="fc-column" aria-live="polite">
          {state.status === "empty" && (
            <article className="fc-state fc-state-empty">
              <span aria-hidden="true" className="grid h-14 w-14 place-items-center rounded-full border border-[var(--line)] bg-[var(--surface-muted)] text-[var(--muted)]"><Icon name="leaf" /></span>
              <div className="max-w-md">
                <h2 className="text-lg font-bold">Menunggu foto</h2>
                <p className={`mt-1 ${muted}`}>Ambil atau unggah foto buah atau sayur yang jelas untuk memulai. Untuk hasil terbaik, foto satu item dengan cahaya alami.</p>
              </div>
              <div className="fc-guidance">
                {GUIDANCE.map((item) => (
                  <div key={item.step}>
                    <p className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">{item.step} &middot; {item.title}</p>
                    <p className={`mt-1 ${muted}`}>{item.body}</p>
                  </div>
                ))}
              </div>
            </article>
          )}

          {state.status === "selected" && (
            <article className="fc-state">
              <div className="fc-result-head">
                <div>
                  <h2 className="text-lg font-bold">Foto siap dianalisis</h2>
                  <p className={`mt-1 ${muted}`}>Foto sudah dimuat. Jalankan Food Check untuk memeriksa petunjuk visual pada permukaan.</p>
                </div>
                <span className="fc-pill fc-pill-neutral">Menunggu</span>
              </div>
              <button type="button" className="button-primary" disabled={busy} onClick={analyze}>Analisis foto</button>
            </article>
          )}

          {busy && (
            <article className="fc-state" role="status">
              <div className="fc-row">
                <span className="fc-spinner" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold">{visionState.status === "loading" ? "Menjalankan model Food Vision V3…" : "Memeriksa kondisi yang terlihat…"}</h2>
                  <p className={`mt-1 ${muted}`}>Memeriksa kecocokan kategori, tekstur permukaan, dan petunjuk warna.</p>
                </div>
              </div>
              <div className="fc-meter fc-meter-loading" aria-hidden="true"><span /></div>
            </article>
          )}

          {state.status === "error" && (
            <article className="fc-state" role="alert">
              <div className="status-danger">
                <p className="font-semibold">Analisis tidak dapat diselesaikan</p>
                <p className="mt-1">{state.message} Foto Anda masih siap dicoba ulang.</p>
              </div>
              <div className="fc-row">
                <button type="button" className="button-primary" disabled={!file || busy} onClick={analyze}>Coba lagi</button>
                <button type="button" className="button-secondary" disabled={busy} onClick={() => inputRef.current?.click()}>Pilih foto lain</button>
              </div>
            </article>
          )}

          {visionState.status === "error" && (
            <article className="fc-state" role="alert">
              <div className="status-danger">
                <p className="font-semibold">Klasifikasi Food Vision V3 tidak tersedia</p>
                <p className="mt-1">{visionState.message} Anda tetap dapat menggunakan Analisis foto (AI).</p>
              </div>
            </article>
          )}

          {visionState.status === "done" && (
            <article className="fc-state" aria-labelledby="vision-v3-result">
              <div className="fc-result-head">
                <div>
                  <div className="fc-row">
                    <span className="fc-pill fc-pill-accent">Model CV</span>
                    <span className="text-xs text-[var(--muted)]">{visionState.prediction.model_version} &middot; {visionState.prediction.inference_time_ms} ms</span>
                  </div>
                  <h2 id="vision-v3-result" className="mt-2 text-lg font-bold">{CLASS_LABEL[visionState.prediction.predicted_class]}</h2>
                </div>
                <span className={`fc-pill ${UNCERTAINTY_PILL[visionState.prediction.uncertainty_status]}`}>
                  Ketidakpastian {UNCERTAINTY_LABEL[visionState.prediction.uncertainty_status]}
                </span>
              </div>
              <div>
                <div className="fc-row justify-between">
                  <span className="text-sm font-semibold">Skor model</span>
                  <span className="fc-pill fc-pill-neutral tabular-nums">{(visionState.prediction.raw_confidence * 100).toFixed(1)}% &middot; belum dikalibrasi</span>
                </div>
                <div className="fc-meter mt-2" aria-hidden="true"><span style={{ width: `${Math.max(visionState.prediction.raw_confidence * 100, 2)}%` }} /></div>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg border border-[var(--line)] p-2">Fresh: {(visionState.prediction.class_scores.fresh * 100).toFixed(1)}%</div>
                <div className="rounded-lg border border-[var(--line)] p-2">Semi-Fresh: {(visionState.prediction.class_scores.semi_fresh * 100).toFixed(1)}%</div>
                <div className="rounded-lg border border-[var(--line)] p-2">Rotten: {(visionState.prediction.class_scores.rotten * 100).toFixed(1)}%</div>
              </div>
              <p className="text-xs text-[var(--muted)]">{visionState.prediction.confidence_note}</p>
            </article>
          )}
        </div>

        {analysis && (
          <article className="fc-state" aria-labelledby="photo-result">
            <header className="fc-result-head">
              <div>
                <div className="fc-row">
                  <span className="fc-pill fc-pill-neutral">{analysis.is_food ? "Makanan" : "Bukan makanan"}</span>
                  <span className="text-xs text-[var(--muted)]">Perkiraan visual</span>
                </div>
                <h2 id="photo-result" className="mt-2 text-xl font-bold">{analysis.food_identification}</h2>
              </div>
              <span className={`fc-pill ${analysis.is_food ? "fc-pill-success" : "fc-pill-warning"}`}>
                {analysis.is_food ? "Kondisi terlihat" : "Di luar cakupan"}
              </span>
            </header>

            {!analysis.is_food && (
              <div className="status-danger text-sm">
                <p className="font-semibold">Di luar kategori yang didukung</p>
                <p className="mt-1">FoodLoop Food Check baru mendukung buah dan sayur. Daging, ayam, dan ikan belum didukung.</p>
              </div>
            )}

            {analysis.is_food && analysis.confidence_or_uncertainty.level === "rendah" && (
              <div className="status-alert text-sm">
                <p className="font-semibold">Hasil visual belum meyakinkan</p>
                <p className="mt-1">Coba foto ulang dengan cahaya lebih terang, jarak lebih dekat, dan permukaan makanan yang fokus.</p>
              </div>
            )}

            <div>
              <div className="fc-row justify-between">
                <span className="text-sm font-semibold">Keyakinan AI</span>
                <span className="fc-pill fc-pill-accent">{LEVEL_LABEL[analysis.confidence_or_uncertainty.level]}</span>
              </div>
              <div className="fc-meter mt-2" aria-hidden="true"><span style={{ width: `${LEVEL_PCT[analysis.confidence_or_uncertainty.level]}%` }} /></div>
              <p className={`mt-2 ${muted}`}>{analysis.confidence_or_uncertainty.reason}</p>
            </div>

            <p className="text-sm leading-6"><span className="font-semibold">Kondisi yang tampak:</span> {analysis.visible_condition}</p>
            <List title="Yang terlihat di foto" entries={analysis.visual_indicators} />
            <List title="Kemungkinan masalah (belum pasti)" entries={analysis.possible_concerns} />

            {analysis.recommended_action.length > 0 && (
              <section className="rounded-lg border border-[var(--line)] bg-[var(--surface-muted)] p-3">
                <h3 className="text-sm font-bold">Saran langkah berikutnya</h3>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{analysis.recommended_action.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
              </section>
            )}

            <details className="fc-details">
              <summary>Pahami hasil ini <span className="fc-pill fc-pill-neutral">AI FoodLoop</span></summary>
              <div className="fc-column">
                <div>
                  <h3 className="text-sm font-bold">Yang tidak dapat dipastikan dari foto</h3>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{analysis.limitations.map((entry, index) => <li key={index}>{entry}</li>)}</ul>
                </div>
                <div>
                  <h3 className="text-sm font-bold">Pertanyaan untuk Anda periksa sendiri</h3>
                  <p className={`mt-1 ${muted}`}>Hal-hal ini tidak terlihat di foto, tetapi sering lebih menentukan.</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{FOLLOW_UP_QUESTIONS.map((question) => <li key={question}>{question}</li>)}</ul>
                </div>
              </div>
            </details>

            {needsPhysicalCheck(analysis) && (
              <div role="note" className="status-alert text-sm leading-6">
                <p className="font-semibold">Perlu pemeriksaan langsung.</p>
                <p>Hasil foto ini belum cukup untuk memutuskan. Periksa makanan secara langsung tanpa mencicipi. Jika makanan akan dibagikan atau dijual, ikuti pedoman keamanan pangan resmi atau tanyakan kepada petugas yang kompeten. Jika ragu, jangan dikonsumsi.</p>
              </div>
            )}

            <div className="fc-row">
              <button type="button" className="button-secondary" disabled={busy} onClick={() => void classifyV3()}>
                {visionState.status === "loading" ? "Mengklasifikasi…" : "Klasifikasi Food Vision V3"}
              </button>
              <button type="button" className="button-secondary" disabled={busy} onClick={() => inputRef.current?.click()}>Foto lain</button>
            </div>

            <p className="fc-footnote">Dihasilkan AI &middot; {state.status === "done" ? state.model : ""} &middot; Ini pengamatan visual, bukan hasil uji laboratorium. Akurasinya belum diukur dengan dataset uji.</p>
          </article>
        )}
      </section>
    </div>
  );
}
