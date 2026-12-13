# Phase 5 — Test Report

Tanggal: 2026-12-12. Semua hasil di bawah benar-benar dijalankan; tidak ada hasil yang diperkirakan.
Lingkungan uji langsung: `next build` + `next start`, env hanya di proses shell
(`AI_PROVIDER=litellm`, `LITELLM_BASE_URL=http://localhost:4000/v1`, `LITELLM_API_KEY=<dari ~/.env>`,
`FLOWISE_API_URL=http://localhost:3001`, `FLOWISE_CHATFLOW_ID=<Chatflow FoodLoop RAG Assistant>`).
Uji browser: Chrome headless lewat DevTools Protocol (skrip di luar repo, tanpa dependency baru).

## Pemeriksaan otomatis
| Perintah | Hasil |
|---|---|
| `npm run typecheck` | PASS (exit 0) |
| `npm run lint` | PASS (exit 0) |
| `npm test` | PASS — 65/65 |
| `npm run build` | PASS — 10 route (5 halaman statis baru/lama + 3 API dinamis) |
| `git diff --check` | PASS (exit 0) |

## Rincian
| # | Pengujian | Langkah | Diharapkan | Aktual | Status |
|---|---|---|---|---|---|
| 1 | Unit Inventory | `tests/inventory.test.ts` (7) | Validasi, CRUD murni, filter, data rusak dibuang | Sesuai | PASS |
| 2 | Unit Waste Insights | `tests/insights.test.ts` (5) | Klasifikasi tanggal, total per satuan, tidak menjumlah lintas satuan | Sesuai | PASS |
| 3 | Unit persiapan data AI | `tests/surplus-explainer.test.ts` | Fakta dari `computeInsights`, angka yang diizinkan | Sesuai | PASS |
| 4 | Unit validasi respons AI | explainer + food-image tests | Struktur salah, angka karangan, klaim keamanan → ditolak | Sesuai | PASS |
| 5 | API AI Assistant (live) | POST `/api/assistant/explain`, 4 item | 200, `foodloop-primary`, angka lolos validasi | 200 dalam 4,5 dtk, `risks` terisi | PASS |
| 6 | API Flowise (live) | POST `/api/knowledge/ask` | 200 + jawaban; sumber bila ada | 200 dalam 47 dtk, `sources=[]` | PASS (konektor) |
| 7 | API foto (live) | POST gambar uji sintetis lingkaran merah | 200, analisis terstruktur | 200 dalam 2,7 dtk, `is_food=false`, limitations lengkap | PASS (pipeline) |
| 7b | API foto, file palsu | Teks berekstensi .png | 400 `unsupported_type` | 400 | PASS |
| 8 | Provider mati | `LITELLM_BASE_URL` → port 4999 | 502 + pesan jelas, tanpa detail internal | `ai_network` 502 (explain & foto) | PASS |
| 9 | Flowise mati | `FLOWISE_API_URL` → port 3999 | 502 + pesan jelas | `knowledge_network` 502 | PASS |
| 10 | Qdrant tidak tersedia | — | Pesan jelas | Tidak dapat disimulasikan tanpa mengubah konfigurasi Flowise. Konektor memetakan HTTP 5xx Flowise ke `knowledge_unavailable` (unit test) | BLOCKED (live) |
| 11 | RAG mengambil dokumen dari Qdrant | Pertanyaan tentang dokumen | Jawaban + sumber | Koleksi 0 point; model menjawab tanpa dokumen | **FAIL — data belum di-upsert** |
| 12 | Gemini primary | `disable_fallbacks`, baca header | Endpoint Gemini | `generativelanguage…/gemini-3.5-flash-lite`, fallback 0 (teks & gambar) | PASS |
| 13 | Fallback nyata | Paksa primary gagal | Dilayani cadangan, dilabeli cadangan | Mode mock dinonaktifkan di proxy; tidak mengubah config | NOT VERIFIED |
| 14 | Semua provider gagal | Proxy tak terjangkau | Pesan jelas | `ai_network` (lihat #8) | PASS |
| 15 | Inventory/Insights tanpa AI | Uji browser tidak memanggil API untuk CRUD/Insights/Reports | Berfungsi | Berfungsi | PASS |
| 16 | Browser alur utama | 28 pemeriksaan (lihat bawah) | Semua lulus | 28/28 | PASS |
| 17 | Responsif | 390 px pada 6 halaman | Tanpa overflow horizontal | overflow 0 px di semua halaman | PASS |
| 18 | Secret di browser | Pindai HTML + 14 bundle JS | Tidak ada key/URL internal | Tidak ditemukan | PASS |
| 19 | Secret di repo | Cocokkan 15 nilai env asli ke 95 file | Tidak ada key | Hanya URL localhost (bukan secret) | PASS |
| 20 | Akurasi foto makanan nyata | — | Metrik dari dataset | Belum ada dataset | NOT VERIFIED |

### Pemeriksaan browser (28/28 PASS)
Empty state Insights & Reports; pesan validasi; tambah 5 item lewat form → LocalStorage; data bertahan setelah reload;
tidak ada id ganda saat form tambah + edit terbuka; label form edit menunjuk field yang benar; edit jumlah tersimpan;
hapus meminta konfirmasi; hapus menghapus item; Insights 4 / 2 / 1 sesuai data; urutan prioritas Reports;
rekomendasi + keterbatasan Reports; explainer lewat UI berlabel `foodloop-primary` + "Data yang dipakai";
Knowledge Assistant lewat UI berlabel "tanpa sumber dokumen"; tanpa markdown mentah; tidak ada secret di bundle;
pratinjau foto + tombol ganti/hapus; hasil analisis foto + peringatan keamanan statis; hapus foto mereset;
6 halaman tanpa overflow di 390 px; navigasi memuat semua modul; tidak ada error konsol.

## Bug yang ditemukan dan diperbaiki selama pengujian
1. **Id elemen ganda di form Inventory** — form tambah dan form edit memakai id yang sama (`food-quantity`, dst.),
   sehingga label form edit menunjuk input form tambah. Diperbaiki dengan prefix `useId()`; dibuktikan uji browser.
2. **Markdown mentah** (`**`) di jawaban Knowledge Assistant — dibersihkan sebelum ditampilkan.
3. **Istilah teknis di penjelasan AI** (`daysLeft 0`, tanggal ISO) — instruksi AI diperjelas untuk pemula.
