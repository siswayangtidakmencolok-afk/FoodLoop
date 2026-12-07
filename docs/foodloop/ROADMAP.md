# Roadmap FoodLoop AI

Prinsip: fondasi dulu, fitur kompleks belakangan. Satu fase baru dimulai setelah syarat
fase sebelumnya terpenuhi. Checklist rinci ada di [PHASES.md](PHASES.md).

## Phase 0 — Project Audit and Documentation
- **Tujuan:** memahami kondisi project yang sebenarnya dan menetapkan aturan kerja.
- **Pekerjaan:** audit struktur, konfigurasi, dan script; tulis `docs/foodloop/`.
- **Hasil:** dokumentasi dasar dan daftar masalah yang diketahui.
- **Syarat lanjut:** dokumentasi disetujui pemilik project; masalah kritis (lihat PHASES.md) sudah diputuskan penanganannya.

## Phase 1 — Stable Application Foundation
- **Tujuan:** aplikasi bisa dijalankan dan dibangun dengan konsisten dari repo sendiri.
- **Pekerjaan:** (opsional) pindahkan folder ke `C:\Projects\FoodLoop`, atur `turbopack.root`/lockfile, tambah script `typecheck`,
  ganti konten template (judul, metadata, halaman awal) dengan kerangka FoodLoop, buat layout
  dan navigasi dasar (Inventory, Insights, Assistant, Reports sebagai halaman kosong yang jujur).
- **Hasil:** `dev`, `lint`, `typecheck`, `build` lulus tanpa warning konfigurasi; navigasi stabil.
- **Syarat lanjut:** semua pemeriksaan lulus; tidak ada konten template tersisa yang menyesatkan.

## Phase 2 — Inventory Foundation
- **Tujuan:** CRUD data makanan paling dasar.
- **Pekerjaan:** definisikan tipe `FoodItem` (nama, jumlah, satuan, tanggal kedaluwarsa, dsb.);
  form tambah/edit, daftar, hapus; penyimpanan lokal (mis. `localStorage`) di balik satu modul
  penyimpanan agar mudah diganti nanti.
- **Hasil:** pengguna bisa mengelola daftar makanan dan data bertahan setelah refresh.
- **Syarat lanjut:** CRUD diuji manual; framework test dasar dipasang dan logika inti punya unit test.

## Phase 3 — Data Validation and Persistence
- **Tujuan:** data yang masuk dan tersimpan dapat dipercaya.
- **Pekerjaan:** validasi input (jumlah positif, tanggal valid, field wajib), state kosong,
  penanganan data rusak di penyimpanan, versi skema data, ekspor/impor sederhana (opsional).
- **Hasil:** aplikasi tidak crash karena input atau data tersimpan yang tidak valid.
- **Syarat lanjut:** test untuk validasi dan pemulihan data lulus.

## Phase 4 — Deterministic Waste Insights
- **Tujuan:** ringkasan berbasis perhitungan nyata, tanpa AI.
- **Pekerjaan:** fungsi murni untuk: item mendekati kedaluwarsa, item kedaluwarsa, total per kategori;
  tampilan ringkasan dan laporan sederhana.
- **Hasil:** angka insight dapat ditelusuri ke data dan diverifikasi oleh test.
- **Syarat lanjut:** semua fungsi insight punya unit test, termasuk kasus data kosong.

## Phase 5 — AI Assistant
- **Tujuan:** satu fitur AI kecil dan terukur (mis. "jelaskan prioritas pemakaian stok minggu ini").
- **Pekerjaan:** panggilan AI hanya di server (Route Handler/Server Action), API key di env server,
  input = data inventory + hasil insight Phase 4, output terstruktur dan divalidasi.
- **Hasil:** respons AI sesuai [AI_GUIDE.md](AI_GUIDE.md); menyatakan bila data tidak cukup.
- **Syarat lanjut:** kegagalan AI ditangani dengan pesan jelas; tidak ada secret di client/repo.

## Phase 6 — AI Provider Abstraction
- **Tujuan:** provider AI dapat diganti tanpa mengubah fitur.
- **Pekerjaan:** antarmuka provider tunggal; implementasi pertama (mis. Gemini).
  Ariaseta hanya ditambahkan setelah dokumentasi resmi endpoint, autentikasi, model,
  dan format respons diverifikasi.
- **Hasil:** fitur AI tidak bergantung langsung pada SDK satu provider.
- **Syarat lanjut:** test dengan provider tiruan (mock) lulus.

## Phase 7 — Integration and Reliability
- **Tujuan:** inventory, insights, dan AI bekerja bersama dengan aman.
- **Pekerjaan:** timeout, retry terbatas, fallback ke insight deterministik bila AI gagal,
  pembatasan ukuran input.
- **Hasil:** aplikasi utama tetap berfungsi saat layanan AI bermasalah.
- **Syarat lanjut:** skenario AI mati/lambat/respons tidak valid diuji.

## Phase 8 — Final Testing and Hackathon Preparation
- **Tujuan:** siap didemokan dan disubmit.
- **Pekerjaan:** uji usability, stabilitas, keamanan (secret, input), lengkapi dokumentasi,
  siapkan data demo yang jelas ditandai sebagai contoh, naskah demo, materi submission.
- **Hasil:** demo yang jujur tentang apa yang sudah dan belum berfungsi.
- **Syarat selesai:** semua checklist Phase 8 di PHASES.md terpenuhi.
