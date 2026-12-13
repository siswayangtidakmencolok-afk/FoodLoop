# Phase 5 — Audit Kondisi Proyek

Tanggal audit: 2026-12-12. Branch: `feature/phase-4-provider-abstraction` (belum di-commit).
Semua pemeriksaan dilakukan read-only terhadap layanan eksternal; tidak ada secret yang ditampilkan.

## Lingkungan
| Komponen | Temuan |
|---|---|
| Next.js | 16.5.0 (bukan 16.4.6), React 19.3.1, TypeScript strict, Tailwind 4 |
| Script | `dev`, `build`, `start`, `lint`, `typecheck`, `test` (node:test + loader TS) |
| LiteLLM | `localhost:4000` hidup (`/health/liveliness` 200) |
| Flowise | `localhost:3001` hidup (`/api/v1/ping` 200), Chatflow `FoodLoop RAG Assistant` |
| Qdrant | Qdrant Cloud (bukan lokal; `localhost:6333` tidak ada). Koleksi `fodloop-knowledge` **0 point** |
| `.env.local` | Terisi: `GEMINI_API_KEY`, `ARIASETA_API_KEY`, `QDRANT_API_KEY`. **Kosong**: `FLOWISE_API_URL`, `FLOWISE_API_KEY`, `FLOWISE_CHATFLOW_ID`, `QDRANT_URL`, `QDRANT_COLLECTION`. Belum ada `AI_PROVIDER`/`LITELLM_*` |

## Status per modul

### Sudah berfungsi dan telah diuji
- **Inventory** (CRUD, validasi, filter, LocalStorage, bertahan setelah reload) — unit test + uji browser.
- **Waste Insights** (deterministik, total per satuan) — unit test + uji browser dengan data nyata dari form.
- **AI Surplus Explainer** via LiteLLM `foodloop-primary` — uji langsung dan uji browser.
- **LiteLLM primary = Gemini** — header `x-litellm-model-api-base` = endpoint Gemini `gemini-3.5-flash-lite`, fallback 0.
- **Ariaseta** (`foodloop-ariaseta`) — berhasil saat dipanggil langsung (teks dan gambar).
- **Reports** (baru) — deterministik, unit test + uji browser.
- **Cek Foto Makanan** (baru) — input gambar terbukti diterima model; pipeline end-to-end berjalan (gambar uji sintetis).
- **Next.js → Flowise** (baru) — konektor server berhasil memanggil Prediction API dan menampilkan jawaban di UI.

### Implementasi tersedia tetapi belum diuji secara langsung
- **Label jawaban cadangan (fallback)** — teruji dengan header tiruan; fallback nyata belum bisa dipicu
  (`mock_testing_fallbacks` dinonaktifkan di proxy, dan Gemini sedang sehat).
- **Tampilan sumber dokumen RAG** — teruji dengan respons tiruan; Flowise belum mengirim `sourceDocuments`.
- **Akurasi analisis foto makanan nyata** — belum ada dataset/foto uji.

### Belum tersedia
- Food Vision berbasis model terlatih sendiri (klasifikasi + evaluasi metrik) — belum ada dataset.
- Riwayat/tren Reports (FoodLoop belum menyimpan riwayat).
- Deployment publik.

### Terhambat konfigurasi atau layanan eksternal
| Hambatan | Bukti | Dampak |
|---|---|---|
| Koleksi Qdrant **kosong** | `GET /collections/fodloop-knowledge` → `points_count: 0` | RAG tidak dapat mengambil dokumen apa pun |
| PDF belum di-upsert | Document Store "FoodLoop": 6 chunk, `vectorStoreConfig = null`, tidak dipakai Chatflow | Sama seperti di atas |
| `returnSourceDocuments: false` di Chatflow | flowData node Conversational Retrieval QA Chain | Sumber dokumen tidak pernah dikirim |
| Prompt Flowise mengizinkan menjawab dari "pengetahuan umum" | Jawaban uji mengarang fitur FoodLoop (mis. "menghubungkan retailer dengan konsumen") | Risiko informasi palsu; UI kini menandai "tanpa sumber dokumen" |
| Nama koleksi `fodloop-knowledge` (typo) dan `qdrantVectorDimension` 3972 | flowData node Qdrant; koleksi aktual 3072 dimensi | Dimensi hanya dipakai saat membuat koleksi baru; sebaiknya dibetulkan ke 3072 |
| Chatflow tanpa API key | Prediction API menjawab 200 tanpa Authorization | Aman untuk lokal saja; wajib diberi key sebelum dipublikasikan |
| `foodloop-groq` rusak | 404 `The model gpt-oss-120b does not exist` | Bukan cadangan yang berfungsi |
| `foodloop-openrouter` rusak | 400 `nvidia/nemotron3.5-super-vl is not a valid model ID` | Bukan cadangan yang berfungsi |
| Latensi Flowise ~47–51 detik | Diukur pada 3 panggilan | Timeout konektor diatur 90 detik |

## Git
- Perubahan Phase 4 sebelumnya + Phase 5 belum di-commit.
- File tak terlacak yang bukan bagian kode: `.agents/`, `.claude/`, `skills-lock.json`, dan `tash list`
  (output `git branch` berwarna, kemungkinan salah ketik `git stash list`). Sebaiknya tidak di-commit.
- Pemindaian 95 file project terhadap 15 nilai env asli: tidak ada API key/token di file project.
