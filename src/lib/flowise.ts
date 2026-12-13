// Konektor Flowise Prediction API untuk Knowledge (RAG) Assistant. Hanya dipakai di server.
// Kontrak (diverifikasi dari Flowise 3.1.3 terpasang, dist/utils/buildChatflow.js & validateKey.js):
//   POST {base}/api/v1/prediction/{chatflowId}, header Authorization: Bearer <key> (dicek bila Chatflow punya API key),
//   body { question, streaming, chatId } — chatId dipakai sebagai id sesi/riwayat percakapan.
//   respons { text, chatId, sessionId?, sourceDocuments? }.
// Flowise mengurus retrieval (Qdrant) dan memanggil LLM lewat LiteLLM; modul ini hanya mengirim pertanyaan
// dan membaca jawaban + sumber dokumen. Tidak ada jawaban cadangan buatan bila Flowise gagal.

export const QUESTION_MIN = 3;
export const QUESTION_MAX = 1000;
const DEFAULT_TIMEOUT_MS = 90_000; // Chatflow lokal teramati ~50 detik per jawaban.
const MAX_SOURCES = 6;
const EXCERPT_MAX = 280;

export type KnowledgeErrorCode =
  | "invalid_question"
  | "invalid_context"
  | "not_configured"
  | "knowledge_auth"
  | "knowledge_not_found"
  | "knowledge_unavailable"
  | "knowledge_network"
  | "knowledge_timeout"
  | "knowledge_failed";

const MESSAGES: Record<KnowledgeErrorCode, string> = {
  invalid_question: `Pertanyaan harus berisi ${QUESTION_MIN}–${QUESTION_MAX} karakter.`,
  invalid_context: "Data Inventory yang dikirim tidak valid. Muat ulang halaman lalu coba lagi.",
  not_configured: "Knowledge Assistant belum dikonfigurasi di server (FLOWISE_API_URL dan FLOWISE_CHATFLOW_ID).",
  knowledge_auth: "Server ditolak oleh Flowise (API key Flowise tidak valid).",
  knowledge_not_found: "Chatflow Flowise tidak ditemukan. Periksa FLOWISE_CHATFLOW_ID.",
  knowledge_unavailable: "Flowise gagal memproses pertanyaan (layanan pengetahuan atau model sedang bermasalah).",
  knowledge_network: "Server tidak dapat menghubungi Flowise. Pastikan Flowise berjalan.",
  knowledge_timeout: "Flowise terlalu lama menjawab. Coba lagi.",
  knowledge_failed: "Flowise tidak memberikan jawaban yang dapat dipakai.",
};

export function knowledgeErrorMessage(code: KnowledgeErrorCode): string {
  return MESSAGES[code];
}

export type KnowledgeSource = { title: string; page: number | null; excerpt: string };

export type KnowledgeAnswer = {
  answer: string;
  /** Sumber dari Flowise. Kosong berarti jawaban TIDAK terbukti berasal dari dokumen. */
  sources: KnowledgeSource[];
};

/** Ringkasan data aplikasi (dihitung kode) yang ikut dikirim bersama pertanyaan. */
export type AppDataSummary = {
  today: string;
  totalItems: number;
  expiringSoon: number;
  expired: number;
  withoutDate: number;
  quantityByUnit: { unit: string; quantity: number }[];
};

export type KnowledgeResponse =
  | ({ ok: true; chatId: string; appData: AppDataSummary | null } & KnowledgeAnswer)
  | { ok: false; error: KnowledgeErrorCode; message: string };

export type FlowiseConfig = { baseUrl: string; chatflowId: string; apiKey?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `FLOWISE_API_URL` boleh berupa origin (http://localhost:3001) atau diakhiri /api/v1. */
export function getFlowiseConfig(env: Record<string, string | undefined> = process.env): FlowiseConfig | null {
  const rawUrl = env.FLOWISE_API_URL?.trim();
  const chatflowId = env.FLOWISE_CHATFLOW_ID?.trim();
  if (!rawUrl || !chatflowId || !UUID.test(chatflowId)) return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const baseUrl = `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/api\/v1$/, "")}`;
  const apiKey = env.FLOWISE_API_KEY?.trim() || undefined;
  return { baseUrl, chatflowId, apiKey };
}

export function predictionUrl(config: FlowiseConfig): string {
  return `${config.baseUrl}/api/v1/prediction/${config.chatflowId}`;
}

export function parseQuestion(body: unknown): { ok: true; question: string } | { ok: false } {
  if (typeof body !== "object" || body === null) return { ok: false };
  const q = (body as { question?: unknown }).question;
  if (typeof q !== "string") return { ok: false };
  const question = q.trim().replace(/\s+/g, " ");
  return question.length >= QUESTION_MIN && question.length <= QUESTION_MAX ? { ok: true, question } : { ok: false };
}

/** chatId opsional dari browser; harus UUID agar tidak bisa dipakai menyisipkan nilai lain ke Flowise. */
export function parseChatId(value: unknown): { ok: true; chatId: string | null } | { ok: false } {
  if (value === undefined || value === null || value === "") return { ok: true, chatId: null };
  return typeof value === "string" && UUID.test(value) ? { ok: true, chatId: value.toLowerCase() } : { ok: false };
}

/**
 * Pertanyaan yang dikirim ke Flowise. Bila ada data aplikasi, data itu ditandai jelas sebagai fakta terverifikasi
 * dari FoodLoop agar model memisahkannya dari isi dokumen dan tidak mengarang angka lain.
 */
export function buildFlowiseQuestion(question: string, appDataFacts: string | null): string {
  if (!appDataFacts) return question;
  return [
    "DATA APLIKASI FOODLOOP (fakta terverifikasi, dihitung aplikasi dari Inventory pengguna; jangan mengubah atau menambah angka):",
    appDataFacts,
    "",
    "Aturan jawaban: pisahkan (1) fakta dari data aplikasi di atas, (2) informasi dari dokumen panduan, dan (3) rekomendasi.",
    "Jika dokumen tidak memuat informasi yang relevan, katakan dengan jelas. Jangan mengarang isi dokumen, kutipan, angka, tanggal, atau kondisi makanan.",
    "\"Batas tersedia\" adalah tanggal yang dicatat pengguna, BUKAN tanggal kedaluwarsa resmi. Jangan menyatakan makanan berbahaya, basi, atau aman hanya dari tanggal; sarankan pemeriksaan kondisi fisik dan penyimpanan, dan jangan dikonsumsi bila ragu. Jangan menyarankan mencicipi.",
    "Gunakan bahasa sederhana untuk pemula dan jangan menyebut nama field data.",
    "",
    `PERTANYAAN PENGGUNA: ${question}`,
  ].join("\n");
}

function sourceTitle(metadata: Record<string, unknown>): string {
  // `source_title` diisi lewat metadata loader di chatflow. Loader PDF Flowise mengisi `source` dengan "blob"
  // untuk file unggahan, yang bukan judul dokumen sehingga diabaikan.
  for (const key of ["source_title", "title", "fileName", "filename", "pdf_name", "source"]) {
    const v = metadata[key];
    if (typeof v === "string" && v.trim() && v.trim().toLowerCase() !== "blob") return v.split(/[\\/]/).pop()!.trim();
  }
  return "Dokumen tanpa nama";
}

function sourcePage(metadata: Record<string, unknown>): number | null {
  const loc = metadata.loc as { pageNumber?: unknown } | undefined;
  const candidates = [metadata.page, metadata.pageNumber, loc?.pageNumber];
  const n = candidates.find((v) => typeof v === "number" && Number.isFinite(v));
  return typeof n === "number" ? n : null;
}

/** Membaca respons Prediction API: { text, sourceDocuments?: [{ pageContent, metadata }] }. */
export function parsePrediction(json: unknown): { ok: true; value: KnowledgeAnswer } | { ok: false } {
  if (typeof json !== "object" || json === null) return { ok: false };
  const { text, sourceDocuments } = json as { text?: unknown; sourceDocuments?: unknown };
  const answer = typeof text === "string" ? text.trim() : "";
  if (!answer) return { ok: false };
  const sources: KnowledgeSource[] = [];
  const seen = new Set<string>();
  if (Array.isArray(sourceDocuments)) {
    for (const doc of sourceDocuments) {
      if (typeof doc !== "object" || doc === null) continue;
      const d = doc as { pageContent?: unknown; metadata?: unknown };
      const metadata = typeof d.metadata === "object" && d.metadata !== null ? (d.metadata as Record<string, unknown>) : {};
      const excerpt = typeof d.pageContent === "string" ? d.pageContent.trim().replace(/\s+/g, " ").slice(0, EXCERPT_MAX) : "";
      if (!excerpt) continue;
      const source = { title: sourceTitle(metadata), page: sourcePage(metadata), excerpt };
      const key = `${source.title}|${source.page}|${excerpt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.push(source);
      if (sources.length >= MAX_SOURCES) break;
    }
  }
  return { ok: true, value: { answer, sources } };
}

function errorForStatus(status: number): KnowledgeErrorCode {
  if (status === 401 || status === 403) return "knowledge_auth";
  if (status === 404) return "knowledge_not_found";
  return "knowledge_unavailable";
}

type AskOptions = { config: FlowiseConfig; question: string; chatId: string; fetchImpl?: typeof fetch; timeoutMs?: number };

export async function askFlowise({
  config,
  question,
  chatId,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: AskOptions): Promise<{ ok: true; value: KnowledgeAnswer } | { ok: false; error: KnowledgeErrorCode }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException("timeout", "TimeoutError")), timeoutMs);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  try {
    const response = await fetchImpl(predictionUrl(config), {
      method: "POST",
      headers,
      body: JSON.stringify({ question, chatId, streaming: false }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      console.warn(`[flowise] HTTP ${response.status}`);
      return { ok: false, error: errorForStatus(response.status) };
    }
    const parsed = parsePrediction(await response.json());
    if (!parsed.ok) {
      console.warn("[flowise] respons tanpa teks jawaban");
      return { ok: false, error: "knowledge_failed" };
    }
    return parsed;
  } catch (error) {
    if (controller.signal.aborted) return { ok: false, error: "knowledge_timeout" };
    if (error instanceof SyntaxError) return { ok: false, error: "knowledge_failed" };
    console.warn(`[flowise] gagal terhubung: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false, error: "knowledge_network" };
  } finally {
    clearTimeout(timer);
  }
}
