# FoodLoop AI — Integrasi Backend, RAG, dan Kesiapan Produksi

Diperbarui: 2026-12-12. Dokumen ini mencatat apa yang **benar-benar** terhubung dan terverifikasi.

## 1. Arsitektur dan alur permintaan

```
Browser (AI Workspace /assistant)
 ├─ Pertanyaan bebas ──► POST /api/knowledge/ask (Next.js, server)
 │                         ├─ validasi pertanyaan (3–1000 karakter), chatId (UUID), data Inventory (opsional)
 │                         ├─ ringkasan Inventory dihitung kode (computeInsights) → dikirim sebagai "fakta terverifikasi"
 │                         └─► Flowise Prediction API ─► Qdrant (retrieval) ─► LiteLLM ─► Gemini / cadangan
 ├─ "Analisis surplus" ─► POST /api/assistant/explain ─► LiteLLM (atau Gemini langsung) ─► validasi angka
 └─ Cek Foto (/food-check) ─► POST /api/food-image/analyze ─► LiteLLM (model vision) ─► validasi keamanan

Inventory, Waste Insights, dan Reports: hanya browser + LocalStorage. Tidak memanggil layanan AI apa pun.
```

Semua kunci dibaca di server (`process.env`) tanpa `NEXT_PUBLIC_`. Uji browser memindai HTML + bundle JS:
tidak ada kunci maupun URL layanan internal yang terkirim ke browser.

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
| `AI_PROVIDER` | Analisis surplus | `gemini` (bawaan) atau `litellm` |
| `GEMINI_API_KEY` | Analisis surplus bila `gemini` | |
| `LITELLM_BASE_URL`, `LITELLM_API_KEY` | Analisis surplus bila `litellm`; **selalu** untuk Cek Foto | Gunakan virtual key LiteLLM, bukan master key, di produksi |
| `LITELLM_MODEL`, `LITELLM_VISION_MODEL` | Opsional | Bawaan `foodloop-primary` |
| `FLOWISE_API_URL`, `FLOWISE_CHATFLOW_ID` | Knowledge Assistant | |
| `FLOWISE_API_KEY` | Knowledge Assistant bila Chatflow diberi API key | Disarankan diberi key |
| `QDRANT_*` | Tidak dipakai Next.js | Qdrant diakses oleh Flowise |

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
| Endpoint inferensi | Ada: `/api/food-image/analyze` — memakai **model bahasa multimodal umum** (Gemini via LiteLLM) |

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

- [ ] **Flowise produksi** di host yang dapat dijangkau server Next.js (bukan `localhost`); Chatflow diberi API key.
- [ ] **LiteLLM produksi** (atau `AI_PROVIDER=gemini` langsung bila tanpa proxy); gunakan *virtual key* dengan batas anggaran, bukan master key.
- [ ] Rantai fallback LiteLLM diperbaiki dan diuji (Groq/OpenRouter saat ini salah ID model).
- [ ] Env di Vercel diisi sebagai **server-only**; tidak ada `NEXT_PUBLIC_` untuk rahasia; nilai `localhost` tidak dipakai.
- [ ] **Jaringan**: Flowise & LiteLLM hanya menerima panggilan server-ke-server (allowlist IP/firewall atau autentikasi); CORS Flowise tidak dibuka untuk browser.
- [ ] **Batas waktu fungsi** Vercel cukup untuk Flowise (teramati 15–60 detik) atau kurangi latensi Chatflow.
- [ ] **Rate limiting** untuk `/api/knowledge/ask`, `/api/assistant/explain`, `/api/food-image/analyze` (biaya AI).
- [ ] **Autentikasi pengguna** sebelum publik bila biaya/akses perlu dibatasi.
- [ ] **Data aplikasi**: Inventory saat ini di LocalStorage per perangkat; butuh database bila perlu multi-perangkat/riwayat.
- [ ] **Foto**: tidak disimpan; batas 4 MB. Bila kelak disimpan: storage privat, masa simpan, dan persetujuan pengguna.
- [ ] **Logging/monitoring**: log server hanya kode status/error (tanpa kunci, tanpa isi pertanyaan); tambahkan pemantauan error dan biaya.
- [x] Dokumen v1 ter-upsert (18 point) dan retrieval terverifikasi lokal. [ ] Ulangi untuk Qdrant/Flowise produksi.
