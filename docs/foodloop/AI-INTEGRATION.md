# FoodLoop AI — Integrasi Backend, RAG, dan Kesiapan Produksi

Diperbarui: 2026-12-23. Dokumen ini mencatat apa yang **benar-benar** terhubung dan terverifikasi.

## 0. Keputusan provider (2026-12-20)

**Ariaseta adalah satu-satunya provider AI FoodLoop.** Model: `deepseek-v4-flash` (DeepSeek pada paket
aktif pengguna). Tidak ada provider lain dan **tidak ada rantai fallback**: bila Ariaseta gagal,
permintaan gagal dengan kode error yang jelas dan aplikasi menampilkan pesan, bukan berpindah provider.

Bukti yang dipakai (bukan asumsi):

| Pemeriksaan | Hasil |
|---|---|
| `GET https://router.ariaseta.com/v1/models` | 54 model; `deepseek-v4-flash` ada, `supports_vision: true`, `context_length: 1000000` |
| `POST /v1/chat/completions` (OpenAI-compatible) | 200; mendukung `response_format: json_schema` |
| `reasoning_effort: "none"` | `finish_reason=stop`, `reasoning_tokens=0` |
| `reasoning_effort` default / `"low"` | `finish_reason=length` (1.821 / 1.605 token reasoning) → JSON terpotong |

`deepseek-v4-flash` adalah **model reasoning**. Tanpa `reasoning_effort: "none"`, model menghabiskan
hampir seluruh `max_tokens` untuk reasoning dan jawaban terpotong. Karena itu:

- `src/lib/litellm.ts` **selalu** mengirim `reasoning_effort: "none"`.
- `src/lib/ariaseta.ts` (jalur Cek Foto, langsung ke Ariaseta) juga **selalu** mengirim `reasoning_effort: "none"`.
- `infra/litellm/config.yaml` mencantumkan `allowed_openai_params: ["reasoning_effort"]`; tanpa itu LiteLLM
  menolak parameter tersebut untuk model ber-prefix `openai/` (`UnsupportedParamsError`).

`src/lib/gemini.ts` dan cabang `gemini` di `getAIProvider()` **dihapus**. `AI_PROVIDER` hanya menerima
`litellm`; nilai kosong diperlakukan sebagai `litellm`, nilai lain ditolak dengan `not_configured`.

## 1. Arsitektur dan alur permintaan

```
Browser (AI Workspace /assistant)
 ├─ Pertanyaan bebas ──► POST /api/knowledge/ask (Next.js, server)
 │                         ├─ validasi pertanyaan (3–1000 karakter), chatId (UUID), data Inventory (opsional)
 │                         ├─ ringkasan Inventory dihitung kode (computeInsights) → dikirim sebagai "fakta terverifikasi"
 │                         └─► Gemini embedding ─► Qdrant (retrieval) ─► LiteLLM ─► Ariaseta
 ├─ "Analisis surplus" ─► POST /api/assistant/explain ─► LiteLLM ─► Ariaseta ─► validasi angka
 └─ Cek Foto (/food-check) ─► POST /api/food-image/analyze ─► Ariaseta langsung (model vision) ─► validasi keamanan

Inventory, Waste Insights, dan Reports: hanya browser + LocalStorage. Tidak memanggil layanan AI apa pun.
```

Semua kunci dibaca di server (`process.env`) tanpa `NEXT_PUBLIC_`. Uji browser memindai HTML + bundle JS:
tidak ada kunci maupun URL layanan internal yang terkirim ke browser.

### 1.1 Kendala lokal yang terbukti (bukan bug kode)

| Gejala | Akar masalah | Perbaikan |
|---|---|---|
| Analisis surplus `502 ai_network` | `LITELLM_BASE_URL=http://localhost:4000/v1`, tetapi tidak ada proses di port 4000 | Jalankan proxy LiteLLM |
| Flowise 500 `Access to this host is denied by policy` | Flowise 3.1.3 punya deny list SSRF (`flowise-components/dist/src/httpSecurity.js`) yang memblokir `localhost` dan `127.0.0.0/8`; node LLM memanggil LiteLLM di `http://localhost:4000/v1` | `HTTP_SECURITY_CHECK=false` **hanya di mesin lokal** |
| Proxy LiteLLM gagal start (`get_flat_dependant`) | `litellm 1.96.2` tidak kompatibel dengan `fastapi 0.142.2` | venv terpisah dengan `fastapi==0.115.14` |

`HTTP_SECURITY_CHECK=false` mematikan proteksi SSRF. **Jangan pernah** menyetelnya di Railway atau
production. Di production, Flowise harus memanggil LiteLLM lewat URL publik, sehingga deny list tidak
terpicu.

## 2. Kontrak Flowise (diverifikasi dari kode Flowise 3.1.3 yang terpasang)

| Hal | Nilai | Bukti |
|---|---|---|
| Endpoint | `POST {FLOWISE_API_URL}/api/v1/prediction/{FLOWISE_CHATFLOW_ID}` | `/api/v1/version` → 3.1.3 |
| Autentikasi | `Authorization: Bearer <FLOWISE_API_KEY>`; hanya diperiksa bila Chatflow punya API key | `dist/utils/validateKey.js` (`validateFlowAPIKey`) |
| Sesi | `chatId` di body → dipakai sebagai id sesi/riwayat | `dist/utils/buildChatflow.js` baris 797, `getMemorySessionId` |
| Respons | `{ text, chatId, sessionId?, sourceDocuments? }` | `buildChatflow.js` bagian "Prepare response" |

Uji langsung: pertanyaan lanjutan dengan `chatId` yang sama mengingat nama pengguna; percakapan baru tidak.

## 3. Variabel lingkungan

Lihat `.env.local.example`.

| Variabel | Wajib untuk | Catatan |
|---|---|---|
| `AI_PROVIDER` | Analisis surplus | Hanya `litellm`. Kosong = `litellm`. Nilai lain → `503 not_configured` |
| `ARIASETA_API_KEY` | Cek Foto (`/api/food-image/analyze`) — dibaca **langsung oleh Next.js**; juga dipakai proxy LiteLLM | Server-only, tanpa prefix `NEXT_PUBLIC_` |
| `LITELLM_BASE_URL`, `LITELLM_API_KEY` | Analisis surplus & RAG (lewat proxy LiteLLM) | Gunakan virtual key LiteLLM, bukan master key, di produksi. **Tidak** dipakai Cek Foto |
| `LITELLM_MODEL` | Opsional | Bawaan `deepseek-v4-flash`. Jangan pakai alias `foodloop-primary`: alias itu hanya dikenal proxy LiteLLM, Ariaseta membalas HTTP 404 |
| `LITELLM_MASTER_KEY` | Proxy LiteLLM | Wajib untuk menjalankan proxy lokal (dipakai sebagai `master_key`) |
| `GEMINI_API_KEY` | Knowledge Assistant (`/api/knowledge/ask`) | Embedding `gemini-embedding-001` (3072 dim). Server-only |
| `QDRANT_URL`, `QDRANT_API_KEY` | Knowledge Assistant | Koleksi `fodloop-knowledge` di-hardcode di `src/lib/rag-client.ts`; `QDRANT_COLLECTION` tidak dibaca |
| `FLOWISE_*` | Tidak dipakai route aktif | `src/lib/flowise.ts` masih ada untuk tipe kontrak & test; tidak ada route yang memanggil Flowise |

`GEMINI_API_KEY` **dipakai** oleh Knowledge Assistant sebagai embedder (`gemini-embedding-001`, 3072 dim) —
itu model embedding untuk retrieval, bukan provider chat, dan terpisah dari keputusan provider chat
(Ariaseta). `AI_PROVIDER` hanya menerima `litellm`; tidak ada jalur chat ke Gemini.

## 4. Qdrant — status aktual (diverifikasi 2026-12-12)

| Pemeriksaan | Hasil |
|---|---|
| Koleksi | `fodloop-knowledge` (satu-satunya; dipakai ulang, tidak ada yang dihapus) |
| Dimensi koleksi | 3072, Cosine |
| Embedding | `gemini-embedding-001`, output **3072** (diukur langsung lewat API) |
| Node Qdrant di Chatflow | koleksi `fodloop-knowledge`, dimensi **3072** (sebelumnya salah ketik 3972) |
| Jumlah point | **0 → 18** setelah upsert `FoodLoop_AI_Knowledge_Base_v1.pdf` (6 halaman, chunk 1000/150) |
| Metadata chunk | `project`, `topic`, `document_type`, `language`, `version`, `source_title`, `loc.pageNumber` |
| Return Source Documents | **aktif** |
| Prompt respons | memuat `{context}` (sebelumnya tidak ada, sehingga dokumen tidak pernah sampai ke model) |
| `QDRANT_COLLECTION` di `.env.local` | `foodloop-knowledge` — tidak dipakai Next.js; disarankan diganti manual ke `fodloop-knowledge` |

Bukti retrieval (live, Flowise + Qdrant + LiteLLM):
- "Apa urutan sumber informasi yang harus digunakan AI FoodLoop?" → jawaban sesuai bagian 4 dokumen (fakta aplikasi → dokumen RAG → pengetahuan umum); sumber: halaman 1–4.
- "Siapa pemenang Piala Dunia 2010?" → "Dokumen FoodLoop yang tersedia belum membahas hal ini", jawaban umum diberi label terpisah. UI menampilkan badge "Dokumen tidak memuat jawaban".

Catatan:
- Retriever selalu mengembalikan topK=4 potongan, juga untuk pertanyaan tidak relevan. Karena itu badge UI memakai `knowledgeCoverage` (kalimat tetap dari prompt), bukan sekadar jumlah sumber.
- Upsert pertama gagal (vektor kosong): LangChain menelan error `batchEmbedContents` lewat `Promise.allSettled`. Percobaan kedua berhasil; penyebab paling mungkin batas laju sementara. Jika berulang, periksa kredensial "Google Gemini Embedding" di Flowise.
- Upsert ulang dari Chatflow tanpa Record Manager akan menambah duplikat. Untuk memperbarui dokumen, pasang Record Manager atau kosongkan point dahulu.
- Satu node embedding memakai task type `RETRIEVAL_DOCUMENT` untuk dokumen dan pertanyaan.

## 5. Analisis foto — kelayakan

| Komponen | Ada di repo? |
|---|---|
| Model klasifikasi kesegaran yang dilatih | **Tidak** |
| Dataset foto makanan berlabel | **Tidak** |
| Hasil evaluasi (akurasi, F1, confusion matrix) | **Tidak** |
| Endpoint inferensi | Ada: `/api/food-image/analyze` — memakai **model bahasa multimodal umum** (`deepseek-v4-flash` dipanggil **langsung** ke Ariaseta, tanpa LiteLLM) |

Fitur Cek Foto yang ada **bukan** classifier kesegaran dan tidak mengeluarkan skor kesegaran atau akurasi.
Ia meminta model vision umum menjelaskan apa yang terlihat (terverifikasi menerima gambar), lalu
menolak jawaban yang mengklaim makanan aman, bebas bakteri, atau menyarankan mencicipi. UI menampilkan
peringatan statis bahwa foto tidak dapat membuktikan keamanan pangan. Modul ini terpisah dari Inventory dan RAG.

### Usulan modul classifier terpisah (belum dibangun)
- **Data**: foto makanan nyata per kelas (mis. jenis makanan; "tampak normal" vs "tanda kerusakan terlihat"),
  split train/val/test tanpa kebocoran, audit duplikat dan ketidakseimbangan kelas.
- **Model**: fine-tune MobileNet/EfficientNet pralatih; laporkan precision/recall per kelas, macro-F1,
  confusion matrix, ukuran model, latensi CPU.
- **API** (usulan kontrak): `POST /api/food-vision/classify` (multipart `image`) →
  `{ ok, modelVersion, predictions: [{ label, probability }], limitations: string[] }`.
- **Batasan wajib**: prediksi visual tidak dapat menyertifikasi keamanan pangan atau mendeteksi kontaminasi
  yang tak terlihat; tampilkan hanya bersama peringatan dan sebagai saran pemeriksaan.

## 6. Checklist kesiapan produksi (belum dideploy)

- [x] Provider Ariaseta-only, tanpa rantai fallback (`infra/litellm/config.yaml`, diverifikasi 2026-12-20).
- [x] RAG native di Next.js (`src/lib/rag-client.ts`): Gemini embedding → Qdrant → Ariaseta. Flowise tidak lagi dipanggil route aktif.
- [ ] **LiteLLM produksi** dengan `ARIASETA_API_KEY` sebagai secret; gunakan *virtual key* dengan batas anggaran, bukan master key.
- [ ] Env di Vercel diisi sebagai **server-only**; tidak ada `NEXT_PUBLIC_` untuk rahasia; nilai `localhost` tidak dipakai.
- [ ] **Batas waktu fungsi** Vercel cukup untuk RAG (embedding ~2 dtk + Qdrant ~2 dtk + LLM ~2 dtk; terukur 6,2 dtk lokal) dan Cek Foto (timeout 45 dtk).
- [ ] **Rate limiting** untuk `/api/knowledge/ask`, `/api/assistant/explain`, `/api/food-image/analyze` (biaya AI).
- [ ] **Autentikasi pengguna** sebelum publik bila biaya/akses perlu dibatasi.
- [ ] **Data aplikasi**: Inventory saat ini di LocalStorage per perangkat; butuh database bila perlu multi-perangkat/riwayat.
- [ ] **Foto**: tidak disimpan; batas 4 MB. Bila kelak disimpan: storage privat, masa simpan, dan persetujuan pengguna.
- [ ] **Logging/monitoring**: log server hanya kode status/error (tanpa kunci, tanpa isi pertanyaan); tambahkan pemantauan error dan biaya.
- [x] Dokumen v1 ter-upsert (18 point) dan retrieval terverifikasi lokal. [ ] Ulangi untuk Qdrant produksi.

## 7. Uji Preview Vercel (sebelum merge ke `main`)

Preview memakai `NODE_ENV=production`, jadi `FOOD_VISION_CLOUD_URL` wajib bila ingin menguji Food Vision;
tanpa itu `/api/food-vision/predict` membalas `503 not_configured` (perilaku benar, bukan regresi).

| Uji | Endpoint | Lulus bila |
|---|---|---|
| AI Assistant — Analisis surplus | `POST /api/assistant/explain` | 200, `model` = `deepseek-v4-flash`, `explanation` lolos validasi angka |
| AI Assistant — RAG | `POST /api/knowledge/ask` | 200, `answer` terisi, `sources` memuat halaman dokumen |
| RAG tanpa dokumen relevan | `POST /api/knowledge/ask` | 200 dengan jawaban "dokumen belum membahas", bukan jawaban karangan |
| Konfigurasi hilang | keduanya | 503 `not_configured` dengan pesan yang menyebut variabel yang kurang |
| Cek Foto (regresi) | `POST /api/food-image/analyze` | 200, `model` = `deepseek-v4-flash` |

Kedua uji AI Assistant harus dijalankan terpisah: `explain` hanya butuh `LITELLM_*`, sedangkan `ask` juga
butuh `GEMINI_API_KEY`, `QDRANT_URL`, dan `QDRANT_API_KEY`. Kegagalan `ask` saja berarti masalah embedding/Qdrant,
bukan model chat.
