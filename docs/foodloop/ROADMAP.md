# Roadmap FoodLoop AI

Roadmap resmi dari pemilik project (Desember 2026). Satu fase baru dimulai setelah syarat
fase sebelumnya terpenuhi. Checklist rinci ada di [PHASES.md](PHASES.md).

| Phase | Nama | Target |
|---|---|---|
| 0 | Project Foundation | 7–8 Desember |
| 1 | Inventory | 9–10 Desember |
| 2 | Waste Insights | 11–12 Desember |
| 3 | Gemini AI Surplus Explainer | 13–15 Desember |
| 4 | Provider layer dan Ariaseta | 16–17 Desember |
| 5 | Integrasi dan pengujian | 18–20 Desember |
| 6 | Submission SPARK | 21–24 Desember |

## Phase 0 — Project Foundation (7–8 Desember)
- **Tujuan:** aplikasi berjalan stabil dengan kerangka UI FoodLoop, dan dokumentasi siap.
- **Pekerjaan:** audit dan dokumentasi `docs/foodloop/`; dashboard; sidebar dan navigasi;
  halaman kosong Inventory, Waste Insights, AI Assistant; loading state dan error state;
  bahasa UI Indonesia; README root; membersihkan sisa template; script `typecheck`.
- **Hasil:** typecheck, lint, build lulus; semua halaman dapat dibuka dan dinavigasi.
- **Syarat lanjut:** pemeriksaan visual di browser selesai (desktop, mobile, mode gelap).

## Phase 1 — Inventory (9–10 Desember)
- **Tujuan:** pencatatan makanan dasar.
- **Pekerjaan:** tipe `FoodItem`; tambah, lihat, edit, hapus; validasi input dasar;
  state kosong; penyimpanan lokal di balik satu modul penyimpanan.
- **Hasil:** pengguna dapat mengelola daftar makanan dan data bertahan setelah refresh.
- **Syarat lanjut:** CRUD dan validasi diuji; tidak ada crash karena input/data tidak valid.

## Phase 2 — Waste Insights (11–12 Desember)
- **Tujuan:** ringkasan berbasis perhitungan deterministik, tanpa AI.
- **Pekerjaan:** fungsi murni untuk item mendekati kedaluwarsa, item kedaluwarsa,
  ringkasan per kategori; tampilan di halaman Waste Insights.
- **Hasil:** angka insight dapat ditelusuri ke data inventory.
- **Syarat lanjut:** fungsi insight diuji, termasuk kasus data kosong.

## Phase 3 — Gemini AI Surplus Explainer (13–15 Desember)
- **Tujuan:** satu fitur AI kecil: menjelaskan potensi surplus berdasarkan data dan insight.
- **Pekerjaan:** panggilan Gemini hanya di server; API key di env server (tanpa `NEXT_PUBLIC_`);
  input = data inventory + hasil Phase 2; output terstruktur dan divalidasi.
- **Hasil:** penjelasan mengikuti [AI_GUIDE.md](AI_GUIDE.md) dan menyatakan bila data tidak cukup.
- **Syarat lanjut:** error AI ditangani dengan pesan jelas; tidak ada secret di client/repo.

## Phase 4 — Provider layer dan Ariaseta (16–17 Desember)
- **Tujuan:** provider AI dapat diganti tanpa mengubah fitur.
- **Pekerjaan:** antarmuka provider; Gemini sebagai implementasi pertama; Ariaseta ditambahkan
  hanya setelah dokumentasi resmi endpoint, autentikasi, model, dan format respons diverifikasi.
- **Hasil:** fitur AI tidak bergantung langsung pada satu provider.
- **Syarat lanjut:** pengujian dengan provider tiruan (mock) lulus.

## Phase 5 — Integrasi dan pengujian (18–20 Desember)
- **Tujuan:** inventory, insights, dan AI bekerja bersama dengan andal.
- **Pekerjaan:** timeout, retry terbatas, fallback ke insight deterministik saat AI gagal;
  pengujian end-to-end manual dan otomatis seperlunya.
- **Hasil:** aplikasi tetap berfungsi saat layanan AI bermasalah.
- **Syarat lanjut:** skenario AI mati/lambat/respons tidak valid diuji.

## Phase 6 — Submission SPARK (21–24 Desember)
- **Tujuan:** siap didemokan dan disubmit.
- **Pekerjaan:** uji usability, stabilitas, keamanan; dokumentasi final; data demo yang jelas
  ditandai sebagai contoh; naskah demo dan materi submission.
- **Hasil:** demo yang jujur tentang apa yang sudah dan belum berfungsi.
