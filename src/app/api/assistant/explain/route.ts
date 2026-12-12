// POST /api/assistant/explain — AI Surplus Explainer (server-side saja).
// Urutan: validasi input → hitung fakta → minta penjelasan ke provider AI → validasi jawaban.
import { getAIProvider } from "@/lib/ai-provider";
import {
  buildExplainerFacts,
  buildExplainerRequest,
  errorMessage,
  parseExplainRequest,
  parseExplanation,
  type ExplainErrorCode,
  type ExplainResponse,
} from "@/lib/surplus-explainer";

const MAX_BODY_BYTES = 100_000;

function fail(error: ExplainErrorCode, status: number) {
  return Response.json({ ok: false, error, message: errorMessage(error) } satisfies ExplainResponse, { status });
}

export async function POST(request: Request) {
  // Tolak body besar sebelum dibaca bila ukurannya diumumkan; cek lagi setelah dibaca.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail("invalid_request", 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return fail("invalid_request", 413);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("invalid_request", 400);
  }

  // Inventory kosong atau tidak valid tidak pernah dikirim ke provider AI.
  const parsed = parseExplainRequest(body);
  if (!parsed.ok) return fail(parsed.error, 400);

  const selected = getAIProvider();
  if (!selected.ok) return fail(selected.error, 503);
  const { provider } = selected;

  const { facts, allowedNumbers } = buildExplainerFacts(parsed.items, parsed.today);
  const result = await provider.generate(buildExplainerRequest(facts));
  if (!result.ok) return fail(result.error, 502);

  const explanation = parseExplanation(result.text, allowedNumbers);
  if (!explanation.ok) {
    console.warn(`[assistant] jawaban AI ditolak (${explanation.error})`);
    return fail(explanation.error, 502);
  }

  return Response.json({ ok: true, explanation: explanation.value, facts, model: result.servedBy ?? provider.model } satisfies ExplainResponse);
}
