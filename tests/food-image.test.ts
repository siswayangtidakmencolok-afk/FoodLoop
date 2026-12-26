// Test Food Image Check: validasi file, aturan keamanan, struktur jawaban, dan route (fetch palsu).
import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { detectImageType, FOLLOW_UP_QUESTIONS, hasUnsafeClaim, MAX_IMAGE_BYTES, needsPhysicalCheck, parseFoodImageAnalysis, validateImage, type FoodImageAnalysis } from "@/lib/food-image";
import { buildAriasetaChatBody } from "@/lib/ariaseta";
import { POST } from "@/app/api/food-image/analyze/route";

console.warn = () => {};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["ARIASETA_API_KEY", "LITELLM_BASE_URL", "LITELLM_API_KEY", "LITELLM_VISION_MODEL"]) delete process.env[k];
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
  const body = buildAriasetaChatBody("m", { systemInstruction: "s", input: "i", schema: {} }, { mimeType: "image/png", base64: "QUJD" });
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

test("route: LiteLLM configuration alone no longer configures photo analysis", async () => {
  process.env.LITELLM_BASE_URL = "http://localhost:4000/v1";
  process.env.LITELLM_API_KEY = "litellm-secret";
  process.env.LITELLM_VISION_MODEL = "foodloop-primary";
  let calls = 0;
  globalThis.fetch = (async () => { calls += 1; return new Response("{}"); }) as typeof fetch;
  const response = await upload(PNG);
  assert.equal(response.status, 503);
  assert.match(await response.text(), /ARIASETA_API_KEY/);
  assert.equal(calls, 0);
});

type Call = { url: string; init: RequestInit };

function ariasetaReply(content: unknown, status = 200, calls: Call[] = [], model = "deepseek-v4-flash"): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(
      JSON.stringify({ model, choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] }),
      { status, headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
}

test("route: calls Ariaseta directly with model, bearer key, image data URL and JSON schema", async () => {
  process.env.ARIASETA_API_KEY = "ariaseta-secret";
  const calls: Call[] = [];
  globalThis.fetch = ariasetaReply(good, 200, calls);

  const response = await upload(PNG);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.ok, true);
  assert.deepEqual(data.analysis, good);
  assert.equal(data.model, "deepseek-v4-flash");

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://router.ariaseta.com/v1/chat/completions");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer ariaseta-secret");
  assert.equal(headers["Content-Type"], "application/json");

  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.model, "deepseek-v4-flash");
  assert.equal(body.reasoning_effort, "none");
  assert.equal(body.response_format.type, "json_schema");
  assert.equal(body.response_format.json_schema.schema.type, "object");
  assert.ok(body.response_format.json_schema.schema.required.includes("is_food"));
  assert.deepEqual(body.messages[1].content[1], {
    type: "image_url",
    image_url: { url: `data:image/png;base64,${Buffer.from(PNG).toString("base64")}` },
  });

  const serialized = String(calls[0].init.body);
  assert.ok(!serialized.includes("ariaseta-secret"));
  assert.ok(!calls[0].url.includes("ariaseta-secret"));
  assert.ok(!serialized.includes("foodloop-primary"));
});

test("route: unsafe answer is blocked and the key never leaks into the response", async () => {
  process.env.ARIASETA_API_KEY = "ariaseta-secret";
  globalThis.fetch = ariasetaReply({ ...good, visible_condition: "Roti ini aman dimakan." });
  const blocked = await upload(PNG);
  const text = await blocked.text();
  assert.equal(blocked.status, 502);
  assert.match(text, /ai_unsafe/);
  assert.ok(!text.includes("ariaseta-secret"));
});

test("route: Ariaseta HTTP failures map to clear error codes", async () => {
  process.env.ARIASETA_API_KEY = "ariaseta-secret";
  const cases: [number, string][] = [[400, "ai_bad_request"], [401, "ai_auth"], [403, "ai_auth"], [429, "ai_rate_limited"], [500, "ai_unavailable"], [503, "ai_unavailable"]];
  for (const [status, code] of cases) {
    globalThis.fetch = (async () => new Response(JSON.stringify({ error: { message: "upstream detail" } }), { status })) as typeof fetch;
    const response = await upload(PNG);
    const text = await response.text();
    assert.equal(response.status, 502, `HTTP ${status}`);
    assert.match(text, new RegExp(code), `HTTP ${status}`);
    assert.ok(!text.includes("upstream detail"), `HTTP ${status} must not leak upstream message`);
  }
});

test("route: invalid Ariaseta response and network failure are reported, not thrown", async () => {
  process.env.ARIASETA_API_KEY = "ariaseta-secret";
  globalThis.fetch = (async () => new Response("not json", { status: 200 })) as typeof fetch;
  const invalid = await upload(PNG);
  assert.equal(invalid.status, 502);
  assert.match(await invalid.text(), /ai_failed/);

  globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  const down = await upload(PNG);
  assert.equal(down.status, 502);
  assert.match(await down.text(), /ai_network/);

  globalThis.fetch = (async () => new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "{\"is_food\":" } }] }), { status: 200 })) as typeof fetch;
  const truncated = await upload(PNG);
  assert.equal(truncated.status, 502);
  assert.match(await truncated.text(), /ai_incomplete/);
});

test("route: Ariaseta timeout returns ai_timeout", async (t) => {
  process.env.ARIASETA_API_KEY = "ariaseta-secret";
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let started: () => void = () => {};
  const startedPromise = new Promise<void>((resolve) => { started = resolve; });
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    started();
    return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason)));
  }) as unknown as typeof fetch;

  const pending = upload(PNG);
  await startedPromise;
  t.mock.timers.tick(45_000);
  const response = await pending;
  assert.equal(response.status, 502);
  assert.match(await response.text(), /ai_timeout/);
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
