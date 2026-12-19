## 2026-12-13 - Phase 5B: fondasi baseline Food Vision (branch `feature/food-vision-dataset`)

### Ditambahkan (modul training, belum ada training yang dijalankan)
- `ml/food-vision/src/food_vision/training_spec.py`: bagian tanpa PyTorch - pemuatan split
  `train.csv`/`val.csv` saja (`test.csv` ditolak oleh loader training), pemetaan kelas
  `fresh/semi_fresh/rotten`, pengecekan izolasi train/val, cek keberadaan file gambar,
  metrik (accuracy, macro precision/recall/F1, F1 per kelas, confusion matrix), dan
  metadata versioning model.
- `ml/food-vision/src/food_vision/training.py`: MobileNetV3-Small transfer learning dengan
  bobot ImageNet, augmentasi hanya untuk train, validasi deterministik, dataset lazy
  (satu gambar per `__getitem__`), DataLoader dengan worker terbatas, checkpoint
  `best.pt`/`last.pt` + resume, `history.json`, `config.json`, dan `model-metadata.json`.
  PyTorch diimpor di dalam fungsi supaya modul tetap bisa diimpor di laptop tanpa torch.
- `ml/food-vision/configs/training.yaml`: preset `smoke` (48 gambar/kelas, 1 epoch) dan `baseline`.
- `ml/food-vision/notebooks/train_baseline_mobilenetv3.ipynb`: notebook Google Colab yang
  memasang dan memverifikasi torch/torchvision sendiri, memvalidasi split, menjalankan smoke,
  lalu baseline hanya jika `APPROVED_TO_TRAIN = True`; evaluasi test di balik `EVALUATE_TEST`.
- `ml/food-vision/tests/test_training_spec.py`: 15 tes (split, pemetaan kelas, metrik, metadata,
  struktur notebook, impor tanpa torch).

### Hasil verifikasi
- `python -m pytest tests/ -q` di `ml/food-vision`: 33 passed (18 tes lama + 15 tes baru).
- Split nyata v2: train 9.846 (3267/3279/3300), val 2.113 (700/703/710), overlap path 0,
  overlap source group 0, 40 sampel path gambar ditemukan semua.
- PyTorch tidak dipasang di laptop. Model belum dilatih, jadi belum ada checkpoint nyata.

## 2026-12-12 — Phase 5: RAG terverifikasi, Cek Foto, regresi (branch `feature/phase-4-provider-abstraction`, belum di-commit)

### Flowise / Qdrant (konfigurasi chatflow, backup di luar repo)
- Node Qdrant: dimensi 3972 → 3072 (sesuai koleksi `fodloop-knowledge` dan output `gemini-embedding-001` yang diukur).
- Prompt respons kini memuat `{context}`. Sebelumnya tidak ada, sehingga potongan dokumen tidak pernah sampai ke model.
- Return Source Documents diaktifkan; metadata loader PDF diperbaiki (JSON valid + `source_title`).
- Upsert: point 0 → 18. Retrieval diuji live: pertanyaan dokumen dijawab dari bagian 4; pertanyaan di luar dokumen diberi label "belum dibahas dokumen".

### Aplikasi
- `src/lib/knowledge-coverage.ts`: badge "Berdasarkan dokumen FoodLoop" / "Dokumen tidak memuat jawaban" / "Tanpa dokumen FoodLoop". Retriever selalu mengembalikan topK potongan, jadi jumlah sumber saja tidak cukup.
- Judul sumber memakai `source_title`; placeholder loader `"blob"` diabaikan.
- Cek Foto: urutan hasil (terlihat → kemungkinan masalah → tidak dapat dipastikan → pertanyaan → langkah), pertanyaan tetap tentang lama simpan/suhu/penanganan, dan peringatan pemeriksaan langsung (aturan di kode).

### Verifikasi
- typecheck, lint, test 79/79, build, `git diff --check`: lulus.
- Browser E2E live (Flowise + Qdrant + LiteLLM): 40/40 lulus.

### Catatan
- `main` di GitHub (b7efd5f) tidak memuat file baru yang belum di-track (mis. `ai-provider.ts`, `flowise.ts`, `assistant-workspace.tsx`) padahal file yang di-commit mengimpornya.

## 2026-12-10 — Redesign UI premium orange (branch `feature/premium-orange-ui`)

### Diubah
- Sistem visual global: kanvas warm cream, permukaan putih, teks charcoal, burnt orange sebagai aksen, garis dan radius konsisten, fokus keyboard terlihat, serta layout light-only.
- Sidebar diganti top navigation responsif yang mempertahankan tautan dan penanda halaman aktif.
- Dashboard menjadi ringkasan dinamis dari LocalStorage: total item, item segera habis, item lewat tanggal, item tanpa tanggal, komposisi kategori, dan akses cepat. Semua angka berasal dari `computeInsights`, bukan AI.
- Inventory mendapat tampilan form/kartu baru dan pencarian nama; CRUD, filter kategori, validasi, konfirmasi hapus, dan LocalStorage dipertahankan.
- Waste Insights dan AI Assistant mendapat tata letak baru; kontrak API, alur Gemini, fakta deterministik, dan disclaimer dipertahankan.
- Empty state dan page heading diseragamkan.

### Batas verifikasi
- Belum menjalankan typecheck/lint/test/build atau browser QA pada branch ini. Harus diuji di lingkungan project sebelum merge.
- Perubahan visual tidak mengubah rumus `computeInsights` atau endpoint AI.

# Changelog

Hanya berisi perubahan yang benar-benar terjadi. Format: tanggal, perubahan, alasan.

## 2026-12-12 — AI Workspace + integrasi Flowise lanjutan (belum di-commit)

### Ditambahkan
- AI Workspace (`/assistant`): satu percakapan untuk pertanyaan dokumen (Flowise) dan "Analisis surplus saya"
  (API explain yang sudah ada). Sambutan + saran pertanyaan, Enter kirim / Shift+Enter baris baru,
  percakapan baru, riwayat di sessionStorage, panel "Data Anda saat ini" (dihitung aplikasi), tautan Cek Foto.
- Renderer Markdown aman (`src/lib/markdown.ts`, `components/assistant/markdown.tsx`), tanpa dependency dan tanpa HTML mentah.
- Sesi Flowise lewat `chatId` (kontrak diverifikasi dari Flowise 3.1.3 terpasang).
- Konteks Inventory opsional untuk pertanyaan dokumen: dihitung server dan ditandai sebagai fakta terverifikasi.
- Sumber dokumen dapat dibuka-tutup; tanpa sumber → "Tidak ditemukan dokumen FoodLoop yang relevan".
- `.env.local.example` (+ pengecualian `.gitignore`), `docs/foodloop/AI-INTEGRATION.md`.

### Diubah
- `KnowledgeAssistant` dan panel `SurplusExplainer` di halaman Assistant digantikan AI Workspace;
  `DataUsed` dari `surplus-explainer.tsx` dipakai ulang. Kontrak API tidak berubah selain field tambahan
  `chatId` dan `appData` pada `/api/knowledge/ask`.
- Aturan untuk Flowise: "batas tersedia" bukan tanggal kedaluwarsa resmi; jangan menyimpulkan aman/berbahaya dari tanggal.

## 2026-12-12 — Phase 5: integrasi, Reports, Cek Foto, QA (belum di-commit)

### Ditambahkan
- Knowledge (RAG) Assistant: `src/lib/flowise.ts`, `POST /api/knowledge/ask`, UI di halaman AI Assistant.
  Jawaban tanpa `sourceDocuments` dilabeli "tanpa sumber dokumen".
- Reports: `src/lib/report.ts` (aturan tetap, tanpa AI), halaman `/reports`.
- Cek Foto Makanan: `src/lib/food-image.ts`, `POST /api/food-image/analyze` (LiteLLM, model vision terverifikasi),
  halaman `/food-check`. Validasi isi file, batas 4 MB, penolakan klaim keamanan yang tak terbukti, peringatan statis.
- `quantityByUnit` di Waste Insights; field `risks` di explainer; "Data yang dipakai" ditampilkan.
- Test: inventory, insights, report, flowise, food-image (total 65).
- `docs/foodloop/PHASE-5-AUDIT.md`, `docs/foodloop/PHASE-5-TEST-REPORT.md`.

### Diperbaiki
- Id ganda pada form Inventory saat form tambah dan edit tampil bersamaan.
- Teks UI yang menyebut "Gemini" padahal provider dapat berupa LiteLLM.

## 2026-12-12 — Phase 4: provider layer + LiteLLM (branch `feature/phase-4-provider-abstraction`)

### Ditambahkan
- `src/lib/ai-provider.ts`: antarmuka `AIProvider` dan pemilihan provider dari env server
  (`AI_PROVIDER` = `gemini` (bawaan) | `litellm`). Provider tidak dikenal atau kredensial kurang = `not_configured`, tanpa fallback diam-diam.
- `src/lib/litellm.ts`: klien LiteLLM (`/chat/completions`, `json_schema`, timeout 30 dtk). Model yang menjawab
  dibaca dari header `x-litellm-model-group` / `x-litellm-attempted-fallbacks`; jawaban cadangan diberi label cadangan.
- Test: `tests/litellm.test.ts`, `tests/ai-provider.test.ts`, 3 kasus LiteLLM di `tests/explain-route.test.ts`.

### Diubah
- Route explainer memakai `getAIProvider()`; field `model` = model yang benar-benar menjawab.
- Pesan error dibuat netral provider ("layanan AI", bukan "Gemini").

### Hasil verifikasi (lokal)
- typecheck, lint, 36 test, build lulus.
- LiteLLM per alias dengan `disable_fallbacks`: `foodloop-primary` dilayani endpoint Gemini `gemini-3.5-flash-lite`
  (fallback 0); `foodloop-ariaseta` OK; `foodloop-groq` 404 (model id tanpa prefix `openai/`);
  `foodloop-openrouter` 400 (`nvidia/nemotron3.5-super-vl` bukan model id valid).
- Route `/api/assistant/explain` via LiteLLM: 2/2 HTTP 200, dilayani `foodloop-primary`.
- Belum terverifikasi langsung: label fallback (mock fallback dinonaktifkan di proxy); Flowise Chatflow (kredensial kosong).

## 2026-12-10 — Phase 3: audit dan perbaikan (branch `feature/gemini-surplus-explainer`, belum di-commit)

### Diperbaiki
- **Test tidak ada di repo** (tidak dapat diulang). Ditambahkan `tests/` dan script `npm test`
  memakai `node:test` bawaan Node 24 + loader kecil `tests/support/` untuk alias `@/` dan file `.ts`.
  Tanpa dependency baru. 22 test: validasi input, fakta, struktur output, angka karangan,
  klien Gemini (status HTTP, jaringan, timeout, respons non-JSON), dan route
  (inventory kosong/input tidak valid/tanpa API key → Gemini tidak dipanggil).
- **Format API Gemini bercampur dengan logika bisnis.** `buildInteractionBody` dan
  `extractInteractionText` dipindah dari `surplus-explainer.ts` ke `gemini.ts`. Logika bisnis kini
  hanya membuat `StructuredJsonRequest` netral (`buildExplainerRequest`); `gemini.ts` menyediakan
  `generateStructuredJson`. Alasan: Phase 4 dapat menambah provider tanpa mengubah logika bisnis.
- **Body permintaan dibaca penuh sebelum dicek ukurannya.** Route kini menolak `content-length`
  > 100 KB sebelum membaca body.
- **Kegagalan Gemini tidak tercatat di server.** Ditambahkan `console.warn` berisi status HTTP dan
  kode error Google saja (tanpa API key, tanpa isi inventory) agar QA API asli dapat didiagnosis.

### Hasil verifikasi
- `npm run typecheck`, `npm run lint`, `npm test` (22/22), `npm run build`, `git diff --check` lulus.
- Kode Gemini tidak ada di bundle client; file Inventory dan Waste Insights tidak berubah.
- Belum diuji dengan API key asli maupun di browser.

## 2026-12-09 — Phase 3: Gemini Surplus Explainer (branch `main`, belum di-commit)

### Ditambahkan
- `src/lib/surplus-explainer.ts` (murni): validasi body permintaan (maks 200 item, item tidak
  valid → ditolak, inventory kosong → `empty_inventory`), fakta deterministik dari
  `computeInsights`, skema output `summary`/`observations`/`suggestions`/`limitations`,
  ekstraksi teks dari respons Interactions API, validasi output, dan pesan error berbahasa Indonesia.
  Jawaban AI yang memuat angka di luar fakta input ditolak (`ai_ungrounded`).
- `src/lib/gemini.ts`: klien `fetch` ke `POST https://generativelanguage.googleapis.com/v1beta/interactions`
  (model `gemini-3.5-flash-lite`, header `x-goog-api-key`, timeout 20 detik, `store: false`),
  pemetaan status HTTP 400/401/403/404/429/5xx, error jaringan, dan timeout. Tanpa SDK/dependency baru.
- `src/app/api/assistant/explain/route.ts`: endpoint server; Gemini tidak dipanggil bila input
  tidak valid, inventory kosong, atau `GEMINI_API_KEY` belum diatur.
- `src/components/assistant/surplus-explainer.tsx`: UI dengan state memuat, kosong, meminta,
  error, dan hasil yang ditandai "Dihasilkan AI".

### Diubah
- `src/app/assistant/page.tsx`: placeholder diganti `SurplusExplainer`. Inventory dan Waste Insights tidak diubah.

### Sumber yang diverifikasi (2026-12-09)
- aistudio.google.com: create-interaction, interactions-overview, structured-output, models,
  api-errors, interactions-breaking-changes-may-2026. Interactions API GA dan direkomendasikan
  untuk project baru; header `Api-Revision` tidak diperlukan; teks ada di
  `steps[].content[].text` dengan `type: "model_output"`.
- Belum terkonfirmasi: bentuk respons saat diblokir safety. Penanganan: status selain
  `completed` atau tanpa teks dianggap gagal (`ai_failed`).

### Hasil verifikasi
- 13 test `node:test` (di luar repo) lulus: validasi input, struktur output, angka karangan,
  ekstraksi respons, pemetaan error HTTP/jaringan/timeout.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` lulus; kode Gemini
  tidak ada di bundle client (`.next/static`).
- Belum diuji dengan API key asli maupun di browser.

## 2026-12-08 — Phase 2: Waste Insights (branch `feature/phase-2-waste-insights`, belum di-commit)

### Ditambahkan
- `src/lib/insights.ts`: fungsi murni `computeInsights(items, today)` — total item, jumlah
  per kategori, item dengan `availableUntil` hari ini s.d. +3 hari, item lewat tanggal,
  item tanpa tanggal, dan ringkasan surplus berisiko yang dijumlahkan **per satuan**
  (satuan berbeda tidak pernah dijumlahkan). Helper `toLocalDateString`, `daysBetween`.
- `src/components/insights/insights-view.tsx`: membaca data via `loadInventory()` dan
  tanggal lokal perangkat saat halaman dibuka; empty state + tautan ke Inventory.

### Diubah
- `src/app/insights/page.tsx`: placeholder diganti `InsightsView`. Modul Inventory tidak diubah.

### Hasil verifikasi
- `computeInsights` diuji dengan `node:test` di luar repo (4/4 lulus, termasuk data kosong
  dan pergantian bulan/tahun).
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` lulus.
- Browser QA `/insights` oleh pemilik project (2026-12-09): 2 item (tersedia s.d. 9 dan
  12 Des) → total 2, habis dalam 3 hari 2, lewat tanggal 0, jumlah berisiko per satuan. Sesuai
  perhitungan. QA alur edit/hapus/filter/pembaruan Insights belum dilaporkan; Phase 2 belum
  ditandai selesai.

## 2026-12-08 — Phase 1: Inventory (branch `feature/phase-0-foundation`, belum di-commit)

### Ditambahkan
- `src/lib/inventory.ts`: tipe `FoodItem`, daftar kategori/satuan, validasi input,
  helper tanggal `YYYY-MM-DD` tanpa pergeseran zona waktu, create/update/filter murni,
  dan `parseStoredItems` untuk membuang data tersimpan yang tidak valid.
- `src/lib/inventory-storage.ts`: satu-satunya modul yang mengakses LocalStorage
  (key `foodloop.inventory.v1`); gagal baca/tulis ditangani tanpa crash.
- `src/components/inventory/`: `InventoryManager` (CRUD, filter kategori, status
  penyimpanan) dan `FoodItemForm` (tambah/edit, pesan validasi per field).

### Diubah
- `src/app/inventory/page.tsx`: placeholder Phase 0 diganti `InventoryManager`.

### Keputusan
- Penyimpanan hanya dilakukan saat aksi pengguna, sehingga daftar kosong awal tidak menimpa data.
- Jika data tersimpan gagal dibaca, aplikasi tidak menulis ulang agar data lama tidak tertimpa.
- `createdAt` diisi sekali saat item dibuat; edit mempertahankan `id` dan `createdAt`.

### Hasil verifikasi
- Logika `inventory.ts` diuji dengan `node:test` bawaan Node 24 di luar repo (6/6 lulus);
  tidak ada test framework/script di repo.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` lulus.
- Belum diperiksa manual di browser.

## 2026-12-07 — Perbaikan bug font + pemeriksaan visual Phase 0

### Diperbaiki
- `src/app/globals.css`: `body` memaksa `font-family: Arial, Helvetica, sans-serif`,
  sehingga font Geist yang dimuat `next/font` di `layout.tsx` tidak pernah terpakai.
  Deklarasi itu dihapus; `body` kini mewarisi `font-sans` dari `<body className="font-sans">`.
  Bukti: sebelum perbaikan `getComputedStyle(body).fontFamily` = `Arial, Helvetica, sans-serif`;
  sesudahnya = `Geist, "Geist Fallback"`. Efek samping: warning console
  "preloaded but not used" untuk berkas `.woff2` hilang.

### Hasil verifikasi
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` lulus.
- Pemeriksaan visual browser (desktop 1440px, mobile 390px, mode terang & gelap):
  `/`, `/inventory`, `/insights`, `/assistant` tampil benar; sidebar dan penanda halaman
  aktif (`aria-current="page"`) benar; tidak ada overflow horizontal di level halaman
  (nav mobile menggulir di dalam wadahnya sendiri, sesuai desain).
- Route tak dikenal mengembalikan 404.

### Catatan (belum diubah)
- Halaman 404 memakai teks bawaan Next.js dalam bahasa Inggris. Menambah `not-found.tsx`
  adalah file baru, jadi ditunda sampai pemilik project memutuskan.

## 2026-12-07 — Sisa Phase 0 (branch `feature/phase-0-foundation`)

### Diubah
- ROADMAP.md dan PHASES.md disesuaikan dengan roadmap resmi pemilik project
  (Phase 0–6, 7–24 Desember). Rujukan nomor fase di README, TOOLS, AI_GUIDE ikut disesuaikan.
- README root: konten template `create-next-app` diganti informasi FoodLoop.
- `package.json`: script `typecheck` (`tsc --noEmit`).

### Dihapus
- `public/file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg`: aset template,
  tidak dirujuk di kode, CSS, maupun dokumentasi.

### Keputusan
- Bahasa UI: Indonesia (`lang="id"`).

## 2026-12-07 — Fondasi UI (branch `feature/phase-0-foundation`)

### Ditambahkan
- Layout dengan sidebar/navigasi (`src/components/sidebar.tsx`, `nav-items.ts`).
- Dashboard, serta halaman kosong Inventory, Waste Insights, AI Assistant (tanpa data, tanpa CRUD, tanpa AI).
- `src/app/loading.tsx` dan `src/app/error.tsx` (prop `retry` sesuai Next.js 16.5).
- Metadata FoodLoop AI dan `lang="id"` menggantikan metadata template.

### Hasil verifikasi
- `tsc --noEmit`, `npm run lint`, `npm run build`, `git diff --check` lulus.
- Smoke test `next start`: `/`, `/inventory`, `/insights`, `/assistant` = 200; route tak dikenal = 404.

## 2026-12-07 — Phase 0: Audit ulang

### Diperbarui (dokumentasi saja)
- PHASES.md: masalah repo Git ditandai teratasi untuk FoodLoop; status Phase 0 = sebagian.
- README.md: bagian Repository. ROADMAP.md/PHASES.md: item repo diganti item pindah folder (opsional).
- TOOLS.md: Git + GitHub. AI_GUIDE.md: bagian aturan AI untuk pengembangan.

### Hasil verifikasi
- Repo sendiri di `FoodLoop`, commit `fa3db2c`, sinkron dengan `origin/main`.
- `tsc --noEmit`, `npm run lint`, `npm run build` lulus; warning lockfile home masih ada.

## 2026-12-07 — Phase 0: Audit dan dokumentasi

### Ditambahkan
- `docs/foodloop/` berisi README, ROADMAP, TOOLS, AI_GUIDE, PHASES, CHANGELOG.
- Bagian "FoodLoop project rules" di `AGENTS.md` (di luar blok yang dikelola `next dev`)
  agar agen AI membaca dokumentasi ini sebelum bekerja.

### Hasil audit (tidak ada kode aplikasi yang diubah)
- Project adalah template `create-next-app`: Next.js 16.5.0, React 19.3.1, TypeScript strict,
  Tailwind 4.3.3 via `@tailwindcss/turbopack`, ESLint 10.
- `tsc --noEmit`, `npm run lint`, `npm run build` lulus.
- Ditemukan: repo git berada di folder home, warning lockfile Turbopack, konten template
  belum diganti. Detail di [PHASES.md](PHASES.md#masalah-yang-belum-selesai).

### Keputusan teknis
- Belum menambah dependency, database, autentikasi, atau API AI.
- Perhitungan insight akan deterministik; AI hanya untuk penjelasan/rekomendasi.
