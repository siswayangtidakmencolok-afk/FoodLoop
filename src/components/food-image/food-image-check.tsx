"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ACCEPTED_TYPES, FOLLOW_UP_QUESTIONS, MAX_IMAGE_BYTES, needsPhysicalCheck } from "@/lib/food-image";
import type { FoodVisionClass } from "@/lib/food-vision-client";
import { runFoodCheckWorkflow, type FoodCheckWorkflowResult } from "@/lib/food-check-workflow";

type CheckState =
  | { status: "empty" }
  | { status: "selected" }
  | { status: "checking" }
  | { status: "validation_error"; message: string }
  | { status: "done"; result: FoodCheckWorkflowResult };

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
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [state, setState] = useState<CheckState>({ status: "empty" });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
  }, []);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  async function openCamera() {
    setCameraError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Kamera tidak didukung di browser ini. Silakan gunakan Upload Foto.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError("Izin kamera ditolak atau kamera tidak tersedia. Anda tetap dapat menggunakan Upload Foto.");
    }
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        if (blob.size > MAX_IMAGE_BYTES) {
          setState({ status: "validation_error", message: "Ukuran foto kamera melebihi 4 MB." });
          stopCamera();
          return;
        }
        const captured = new File([blob], `camera-${Date.now()}.jpg`, { type: "image/jpeg" });
        setFile(captured);
        setPreview(URL.createObjectURL(captured));
        setState({ status: "selected" });
        stopCamera();
      },
      "image/jpeg",
      0.9,
    );
  }

function choose(event: ChangeEvent<HTMLInputElement>) {
  const next = event.target.files?.[0] ?? null;
  event.target.value = "";

  if (!next) return;

  if (!(ACCEPTED_TYPES as readonly string[]).includes(next.type)) {
    setFile(null);
    setPreview(null);
    setState({
      status: "validation_error",
      message: "Format foto harus JPG, PNG, atau WebP.",
    });
    return;
  }

  if (next.size > MAX_IMAGE_BYTES) {
    setFile(null);
    setPreview(null);
    setState({
      status: "validation_error",
      message: "Ukuran foto maksimal 4 MB. Gunakan foto yang lebih kecil.",
    });
    return;
  }

  setFile(next);
  setPreview(URL.createObjectURL(next));
  setState({ status: "selected" });
}


  function clear() {
    setFile(null);
    setPreview(null);
    setState({ status: "empty" });
  }

  async function runCheck() {
    if (!file) return;
    setState({ status: "checking" });
    const result = await runFoodCheckWorkflow(file);
    setState({ status: "done", result });
  }

  const busy = state.status === "checking";
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[.9fr_1.1fr]">
      <section className="surface-card space-y-4" aria-labelledby="photo-heading">
        <div>
          <h2 id="photo-heading" className="text-lg font-bold">1. Pilih foto makanan</h2>
          <p className={`mt-1 ${muted}`}>Satu jenis makanan per foto, pencahayaan cukup, dan dari jarak dekat. JPG, PNG, atau WebP, maksimal 4 MB. Foto tidak disimpan oleh FoodLoop.</p>
        </div>
        <input ref={inputRef} id="food-photo" type="file" accept={ACCEPTED_TYPES.join(",")} className="sr-only" onChange={choose} />
        {cameraOpen ? (
          <div className="space-y-3">
            <video ref={videoRef} playsInline muted className="max-h-80 w-full rounded-xl border border-[var(--line)] bg-black object-contain" />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="button-primary" onClick={capturePhoto}>Ambil gambar</button>
              <button type="button" className="button-secondary" onClick={stopCamera}>Tutup kamera</button>
            </div>
          </div>
        ) : preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- pratinjau blob lokal, bukan aset yang dioptimalkan.
          <img src={preview} alt="Pratinjau foto makanan yang dipilih" className="max-h-80 w-full rounded-xl border border-[var(--line)] object-contain" />
        ) : (
          <div className="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-[var(--line)] p-6 text-center text-sm text-[var(--muted)]">
            <p className="font-semibold text-[var(--foreground)]">Pilih sumber foto makanan</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="button-primary" onClick={() => inputRef.current?.click()}>Upload Foto</button>
              <button type="button" className="button-secondary" onClick={openCamera}>Ambil Foto</button>
            </div>
          </div>
        )}
        {cameraError && <p role="alert" className="text-xs text-[var(--danger)]">{cameraError}</p>}
        <div className="flex flex-wrap gap-2">
          {file && !cameraOpen && <button type="button" className="button-primary" disabled={busy} onClick={runCheck}>{busy ? "Memeriksa…" : "Periksa foto"}</button>}
          {file && !cameraOpen && <button type="button" className="button-secondary" disabled={busy} onClick={() => inputRef.current?.click()}>Ganti foto</button>}
          {file && !cameraOpen && <button type="button" className="button-secondary" disabled={busy} onClick={openCamera}>Ambil ulang</button>}
          {file && !cameraOpen && <button type="button" className="button-secondary" disabled={busy} onClick={clear}>Hapus foto</button>}
        </div>
      </section>

      <section className="space-y-4" aria-live="polite">
        <SafetyNotice />
        {state.status === "empty" && <div className="surface-card"><p className="text-sm font-semibold">Belum ada hasil</p><p className={`mt-1 ${muted}`}>Pilih foto, lalu tekan “Periksa foto”.</p></div>}
        {state.status === "selected" && <div className="surface-card"><p className="text-sm font-semibold">Foto siap diperiksa</p><p className={`mt-1 ${muted}`}>Tekan “Periksa foto” untuk menjalankan klasifikasi Food Vision V3, panduan deterministik, dan penjelasan AI.</p></div>}
        {busy && <p role="status" className="surface-card text-sm text-[var(--muted)]">Menjalankan Food Vision V3 dan AI Analyze secara paralel…</p>}
        {state.status === "validation_error" && <div role="alert" className="status-danger text-sm"><p>{state.message}</p></div>}

        {state.status === "done" && (
          <>
            {/* 1. Food Vision V3 (ONNX) */}
            {state.result.cv.ok ? (
              <article className="surface-card space-y-3" aria-labelledby="vision-v3-result">
                <p className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#9a3412]">
                  Model CV · {state.result.cv.prediction.model_version} · {state.result.cv.prediction.inference_time_ms} ms
                </p>
                <h2 id="vision-v3-result" className="text-lg font-bold">{CLASS_LABEL[state.result.cv.prediction.predicted_class]}</h2>
                <p className="text-sm">
                  <span className="font-semibold">Skor model (belum dikalibrasi):</span> {(state.result.cv.prediction.raw_confidence * 100).toFixed(1)}% ·{" "}
                  <span className="font-semibold">Ketidakpastian:</span> {UNCERTAINTY_LABEL[state.result.cv.prediction.uncertainty_status]}
                </p>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg border border-[var(--line)] p-2">Fresh: {(state.result.cv.prediction.class_scores.fresh * 100).toFixed(1)}%</div>
                  <div className="rounded-lg border border-[var(--line)] p-2">Semi-Fresh: {(state.result.cv.prediction.class_scores.semi_fresh * 100).toFixed(1)}%</div>
                  <div className="rounded-lg border border-[var(--line)] p-2">Rotten: {(state.result.cv.prediction.class_scores.rotten * 100).toFixed(1)}%</div>
                </div>
                <p className="text-xs text-[var(--muted)]">{state.result.cv.prediction.confidence_note}</p>
              </article>
            ) : (
              <div role="alert" className="status-danger text-sm">
                <p className="font-semibold">Food Vision V3 tidak tersedia</p>
                <p className="mt-1">{state.result.cv.message}</p>
              </div>
            )}

            {/* 2. Deterministic Decision Support */}
            <article className="surface-card space-y-3" aria-labelledby="decision-support-result">
              <p className="inline-flex rounded-full border border-[var(--line)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                Decision Support Deterministik
              </p>
              <h2 id="decision-support-result" className="text-base font-bold">Panduan Keputusan</h2>
              <p className="text-sm leading-6">{state.result.decision.visual_condition_summary}</p>
              <List title="Langkah yang disarankan" entries={state.result.decision.recommended_actions} />
              <List title="Batasan" entries={state.result.decision.limitations} />
            </article>

            {/* 3. AI Analyze (LiteLLM / Ariaseta) */}
            {state.result.ai.ok ? (
              <article className="surface-card space-y-5" aria-labelledby="photo-result">
                <div>
                  <p className="inline-flex rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-bold uppercase tracking-wide text-[#9a3412]">✦ Penjelasan AI · {state.result.ai.model}</p>
                  <h2 id="photo-result" className="mt-3 text-xl font-bold">{state.result.ai.analysis.is_food ? state.result.ai.analysis.food_identification : "Foto tampaknya bukan makanan"}</h2>
                  <p className="mt-2 text-sm leading-6"><span className="font-semibold">Kondisi yang tampak:</span> {state.result.ai.analysis.visible_condition}</p>
                  <p className={`mt-2 ${muted}`}><span className="font-semibold text-[var(--foreground)]">Tingkat keyakinan AI: {LEVEL_LABEL[state.result.ai.analysis.confidence_or_uncertainty.level]}.</span> {state.result.ai.analysis.confidence_or_uncertainty.reason}</p>
                  {state.result.ai.analysis.is_food &&
  state.result.ai.analysis.confidence_or_uncertainty.level === "rendah" && (
    <div className="status-alert mt-3 text-sm">
      <p className="font-semibold">Hasil visual belum meyakinkan.</p>
      <p className="mt-1">
        Coba foto ulang dengan cahaya lebih terang, jarak lebih dekat,
        dan permukaan makanan yang fokus.
      </p>
    </div>
  )}
                </div>
                <List title="Yang terlihat di foto" entries={state.result.ai.analysis.visual_indicators} />
                <List title="Kemungkinan masalah (belum pasti)" entries={state.result.ai.analysis.possible_concerns} />
                <List title="Yang tidak dapat dipastikan dari foto" entries={state.result.ai.analysis.limitations} />
                <section>
                  <h3 className="text-sm font-bold">Pertanyaan untuk Anda periksa sendiri</h3>
                  <p className={`mt-1 ${muted}`}>Hal-hal ini tidak terlihat di foto, tetapi sering lebih menentukan.</p>
                  <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6">{FOLLOW_UP_QUESTIONS.map((q) => <li key={q}>{q}</li>)}</ul>
                </section>
                <List title="Langkah selanjutnya" entries={state.result.ai.analysis.recommended_action} />
                {needsPhysicalCheck(state.result.ai.analysis) && (
  <div role="note" className="status-alert text-sm leading-6">
    <p className="font-semibold">Perlu pemeriksaan langsung.</p>
    <p>
      Hasil foto ini belum cukup untuk memutuskan. Periksa makanan secara
      langsung tanpa mencicipi. Jika makanan akan dibagikan atau dijual,
      ikuti pedoman keamanan pangan resmi atau tanyakan kepada petugas yang
      kompeten. Jika ragu, jangan dikonsumsi.
    </p>
  </div>
)}

<p className="text-xs leading-5 text-[var(--muted)]">
  Hasil FoodLoop merupakan pengamatan visual, bukan hasil uji laboratorium
  atau jaminan keamanan pangan. Skor model belum dikalibrasi dan hasil
  foto tidak dapat memastikan keberadaan bakteri atau toksin.
</p>

              </article>
            ) : (
              <div role="alert" className="status-danger text-sm">
                <p className="font-semibold">AI Analyze tidak tersedia</p>
                <p className="mt-1">{state.result.ai.message} Fitur FoodLoop lain tetap dapat digunakan.</p>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
