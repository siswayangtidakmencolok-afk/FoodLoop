// Test Food Image Check: validasi file, aturan keamanan, struktur jawaban, dan route (fetch palsu).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { detectImageType, FOLLOW_UP_QUESTIONS, hasUnsafeClaim, MAX_IMAGE_BYTES, needsPhysicalCheck, parseFoodImageAnalysis, validateImage, type FoodImageAnalysis } from "@/lib/food-image";
import { buildChatBody } from "@/lib/litellm";
import { POST } from "@/app/api/food-image/analyze/route";

console.warn = () => {};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_VISION_MODEL"]) delete process.env[k];
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const WEBP = new Uint8Array([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);

test("file type comes from content, not file name", () => {
  assert.equal(detectImageType(PNG), "image/png");
  assert.equal(detectImageType(JPG), "image/jpeg");
  assert.equal(detectImageType(WEBP), "image/webp");
  assert.equal(detectImageType(new TextEncoder().encode("<svg></svg>")), null);
  assert.equal(detectImageType(new TextEncoder().encode("%PDF-1.7")), null);
});

test("validate: empty, too large, unsupported, ok", () => {
  assert.deepEqual(validateImage(new Uint8Array()), { ok: false, error: "invalid_image" });
  const big = new Uint8Array(MAX_IMAGE_BYTES + 1); big.set(PNG);
  assert.deepEqual(validateImage(big), { ok: false, error: "image_too_large" });
  assert.deepEqual(validateImage(new TextEncoder().encode("GIF89a....")), { ok: false, error: "unsupported_type" });
  const ok = validateImage(PNG);
  assert.ok(ok.ok && ok.image.mimeType === "image/png" && ok.image.base64.length > 0);
});

test("vision request uses OpenAI-compatible image_url data URL", () => {
  const body = buildChatBody("m", { systemInstruction: "s", input: "i", schema: {} }, { mimeType: "image/png", base64: "QUJD" });
  assert.deepEqual(body.messages[1].content, [{ type: "text", text: "i" }, { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } }]);
});

test("safety: unproven safety claims rejected, negated statements allowed", () => {
  assert.equal(hasUnsafeClaim(["Makanan ini aman dimakan."]), true);
  assert.equal(hasUnsafeClaim(["Nasi tampak layak dikonsumsi"]), true);
  assert.equal(hasUnsafeClaim(["Cicipi sedikit untuk memastikan."]), true);
  assert.equal(hasUnsafeClaim(["Roti ini bebas bakteri."]), true);
  assert.equal(hasUnsafeClaim(["Terdeteksi bakteri pada permukaan."]), true);
  assert.equal(hasUnsafeClaim(["Roti pasti basi."]), true);
  assert.equal(hasUnsafeClaim(["Foto tidak dapat memastikan makanan aman dimakan."]), false);
  assert.equal(hasUnsafeClaim(["Jangan mencicipi makanan untuk menguji keamanannya."]), false);
  assert.equal(hasUnsafeClaim(["Bakteri tidak dapat dilihat dari foto."]), false);
  assert.equal(hasUnsafeClaim(["Terlihat bintik gelap; periksa lebih lanjut."]), false);
});

const good = {
  is_food: true,
  food_identification: "Kemungkinan roti tawar.",
  visible_condition: "Tampak ada bercak hijau keabu-abuan di permukaan.",
  visual_indicators: ["Bercak berbulu berwarna hijau"],
  possible_concerns: ["Bercak tersebut mungkin jamur."],
  confidence_or_uncertainty: { level: "sedang", reason: "Pencahayaan cukup, tetapi resolusi terbatas." },
  recommended_action: ["Jangan dikonsumsi bila ragu; periksa lebih lanjut."],
  limitations: ["Bau, suhu dan lama penyimpanan tidak terlihat di foto."],
};

test("parse: valid structure passes; missing fields, bad level, unsafe claim rejected", () => {
  assert.deepEqual(parseFoodImageAnalysis(JSON.stringify(good)), { ok: true, value: good });
  assert.deepEqual(parseFoodImageAnalysis("x"), { ok: false, error: "ai_failed" });
  assert.equal(parseFoodImageAnalysis(JSON.stringify({ ...good, is_food: "ya" })).ok, false);
  assert.equal(parseFoodImageAnalysis(JSON.stringify({ ...good, confidence_or_uncertainty: { level: "95%", reason: "x" } })).ok, false);
  assert.equal(parseFoodImageAnalysis(JSON.stringify({ ...good, limitations: undefined })).ok, false);
  assert.deepEqual(parseFoodImageAnalysis(JSON.stringify({ ...good, recommended_action: ["Masih aman dimakan."] })), { ok: false, error: "ai_unsafe" });
});

function upload(bytes: ArrayLike<number> | null, name = "foto.png") {
  const form = new FormData();
  if (bytes) form.append("image", new File([new Uint8Array(bytes)], name));
  return POST(new Request("http://localhost/api/food-image/analyze", { method: "POST", body: form }));
}

test("route: file validation runs before configuration and AI", async () => {
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return new Response("{}"); }) as typeof fetch;
  assert.equal((await upload(null)).status, 400);
  assert.equal((await upload(new TextEncoder().encode("not an image"), "x.png")).status, 400);
  assert.equal((await upload(PNG)).status, 503);
  assert.equal(calls, 0);
});

test("route: success returns validated analysis and served model; unsafe answer is blocked", async () => {
  process.env.LITELLM_BASE_URL = "http://localhost:4000/v1";
  process.env.LITELLM_API_KEY = "vision-secret";
  const reply = (content: unknown) => (async () => new Response(
    JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] }),
    { status: 200, headers: { "x-litellm-model-group": "foodloop-primary", "x-litellm-attempted-fallbacks": "0" } },
  )) as typeof fetch;
  globalThis.fetch = reply(good);
  const ok = await (await upload(PNG)).json();
  assert.equal(ok.ok, true);
  assert.equal(ok.model, "foodloop-primary");
  globalThis.fetch = reply({ ...good, visible_condition: "Roti ini aman dimakan." });
  const blocked = await upload(PNG);
  const text = await blocked.text();
  assert.equal(blocked.status, 502);
  assert.match(text, /ai_unsafe/);
  assert.ok(!text.includes("vision-secret"));
});

test("follow-up questions are fixed in code and cover storage time, temperature and handling", () => {
  const all = FOLLOW_UP_QUESTIONS.join(" ").toLowerCase();
  for (const topic of ["berapa lama", "suhu", "penanganan"]) assert.ok(all.includes(topic), topic);
  assert.equal(hasUnsafeClaim([...FOLLOW_UP_QUESTIONS]), false);
});

test("physical-check warning: shown for concerns, non-high confidence or non-food; not for a clear high-confidence photo", () => {
  const base: FoodImageAnalysis = {
    is_food: true, food_identification: "Nasi", visible_condition: "Tampak putih.", visual_indicators: ["putih"],
    possible_concerns: [], confidence_or_uncertainty: { level: "tinggi", reason: "jelas" }, recommended_action: ["periksa"], limitations: ["bau tidak terlihat"],
  };
  assert.equal(needsPhysicalCheck(base), false);
  assert.equal(needsPhysicalCheck({ ...base, possible_concerns: ["mungkin berjamur"] }), true);
  assert.equal(needsPhysicalCheck({ ...base, confidence_or_uncertainty: { level: "sedang", reason: "buram" } }), true);
  assert.equal(needsPhysicalCheck({ ...base, is_food: false }), true);
});
