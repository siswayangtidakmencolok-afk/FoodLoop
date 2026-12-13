// POST /api/knowledge/ask — Knowledge (RAG) Assistant lewat Flowise. Server-side saja:
// URL, Chatflow ID, dan API key Flowise tidak pernah dikirim ke browser.
// Body: { question, chatId?, inventory?: { items, today } }. Bila `inventory` ada, ringkasannya dihitung di server
// (kode deterministik yang sama dengan Waste Insights) dan dikirim ke Flowise sebagai fakta terverifikasi.
import {
  askFlowise,
  buildFlowiseQuestion,
  getFlowiseConfig,
  knowledgeErrorMessage,
  parseChatId,
  parseQuestion,
  type AppDataSummary,
  type KnowledgeErrorCode,
  type KnowledgeResponse,
} from "@/lib/flowise";
import { buildExplainerFacts, parseExplainRequest } from "@/lib/surplus-explainer";

const MAX_BODY_BYTES = 100_000;

function fail(error: KnowledgeErrorCode, status: number) {
  return Response.json({ ok: false, error, message: knowledgeErrorMessage(error) } satisfies KnowledgeResponse, { status });
}

/** Fakta ringkas untuk Flowise + ringkasan untuk UI. `null` bila tidak dikirim; `"invalid"` bila tidak valid. */
function inventoryContext(value: unknown): { facts: string; summary: AppDataSummary } | null | "invalid" {
  if (value === undefined || value === null) return null;
  const parsed = parseExplainRequest(value);
  if (!parsed.ok) return parsed.error === "empty_inventory" ? null : "invalid";
  const { facts } = buildExplainerFacts(parsed.items, parsed.today);
  const summary: AppDataSummary = {
    today: facts.today,
    totalItems: facts.totalItems,
    expiringSoon: facts.expiringSoon.length,
    expired: facts.expired.length,
    withoutDate: facts.itemsWithoutDate,
    quantityByUnit: facts.quantityByUnit.map((u) => ({ unit: u.unit, quantity: u.quantity })),
  };
  // Nama field netral agar model tidak menyalin istilah teknis ke jawaban.
  const compact = {
    tanggal_hari_ini: facts.today,
    jumlah_item: facts.totalItems,
    item_tanpa_tanggal: facts.itemsWithoutDate,
    total_per_satuan: facts.quantityByUnit,
    per_kategori: facts.byCategory,
    batas_tersedia_dalam_3_hari: facts.expiringSoon.map((i) => ({ nama: i.name, jumlah: i.quantity, satuan: i.unit, keterangan: i.daysLeft === 0 ? "batas tersedia hari ini" : `batas tersedia ${i.daysLeft} hari lagi` })),
    batas_tersedia_sudah_lewat: facts.expired.map((i) => ({ nama: i.name, jumlah: i.quantity, satuan: i.unit, tanggal: i.availableUntil })),
  };
  return { facts: JSON.stringify(compact), summary };
}

export async function POST(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail("invalid_question", 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return fail("invalid_question", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("invalid_question", 400);
  }
  const parsed = parseQuestion(body);
  if (!parsed.ok) return fail("invalid_question", 400);
  const record = body as Record<string, unknown>;
  const chat = parseChatId(record.chatId);
  if (!chat.ok) return fail("invalid_question", 400);
  const context = inventoryContext(record.inventory);
  if (context === "invalid") return fail("invalid_context", 400);

  const config = getFlowiseConfig();
  if (!config) return fail("not_configured", 503);

  const chatId = chat.chatId ?? crypto.randomUUID();
  const result = await askFlowise({ config, chatId, question: buildFlowiseQuestion(parsed.question, context?.facts ?? null) });
  if (!result.ok) return fail(result.error, 502);
  return Response.json({ ok: true, chatId, appData: context?.summary ?? null, ...result.value } satisfies KnowledgeResponse);
}
