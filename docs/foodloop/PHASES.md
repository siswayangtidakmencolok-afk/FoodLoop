# Checklist Fase

Tanda: `[x]` selesai dan diverifikasi, `[ ]` belum. Jadwal di [ROADMAP.md](ROADMAP.md).

## Checklist umum setiap tugas

- [ ] Tujuan tugas jelas dan kecil
- [ ] File relevan sudah diperiksa
- [ ] Perubahan minimal; alasan tiap file dijelaskan
- [ ] `npm run typecheck` lulus
- [ ] `npm run lint` lulus
- [ ] `npm run build` lulus (jika menyentuh kode aplikasi)
- [ ] `git diff --check` lulus
- [ ] Test lulus (setelah framework test ada)
- [ ] CHANGELOG.md diperbarui untuk perubahan penting

## Checklist debugging

- [ ] Reproduksi bug dengan langkah yang jelas
- [ ] Catat pesan error lengkap
- [ ] Jelaskan penyebab sebelum memperbaiki
- [ ] Perbaiki dengan perubahan terkecil
- [ ] Verifikasi ulang + tambah test bila memungkinkan
- [ ] Catat di CHANGELOG.md

## Phase 0 — Project Foundation (7–8 Desember)

Audit dan dokumentasi
- [x] Audit struktur, konfigurasi, script, dan Git
- [x] `docs/foodloop/` dibuat; ROADMAP disesuaikan dengan roadmap resmi
- [x] Repo Git khusus FoodLoop, branch kerja `feature/phase-0-foundation`

Fondasi UI
- [x] Dashboard (`src/app/page.tsx`), tanpa data atau statistik palsu
- [x] Sidebar dan navigasi dengan penanda halaman aktif (`src/components/sidebar.tsx`)
- [x] Halaman kosong Inventory, Waste Insights, AI Assistant
- [x] Loading state (`src/app/loading.tsx`)
- [x] Error state (`src/app/error.tsx`, prop `retry`)
- [x] Bahasa UI Indonesia (`lang="id"`) dan metadata FoodLoop AI

Kebersihan project
- [x] README root diganti dengan informasi FoodLoop
- [x] Aset SVG template yang tidak dipakai dihapus
- [x] Script `typecheck` (`tsc --noEmit`)

Verifikasi
- [x] typecheck, lint, build, `git diff --check` lulus
- [x] Smoke test `next start`: semua route 200, route tak dikenal 404
- [x] Pemeriksaan visual di browser: desktop, lebar mobile, mode gelap, navigasi, halaman aktif
- [ ] Pemilik project meninjau hasil Phase 0

**Syarat lulus:** semua item di atas tercentang.
**Status:** sebagian — menunggu tinjauan pemilik project.

## Phase 1 — Inventory (9–10 Desember)
- [ ] Tipe `FoodItem` didefinisikan
- [ ] Tambah / lihat / edit / hapus
- [ ] Validasi input dasar dan state kosong
- [ ] Modul penyimpanan lokal terpisah dari UI
- **Syarat lulus:** CRUD bekerja, data bertahan setelah refresh, validasi diuji

## Phase 2 — Waste Insights (11–12 Desember)
- [x] Fungsi murni insight + pengujian (termasuk data kosong)
- [x] Tampilan ringkasan di halaman Waste Insights
- **Syarat lulus:** angka insight dapat diverifikasi
- **Status:** sebagian — ringkasan `/insights` sudah diverifikasi pemilik project (2026-12-09);
  QA alur (edit, hapus, filter, pembaruan Insights setelah Inventory berubah) belum dilaporkan.

## Phase 3 — Gemini AI Surplus Explainer (13–15 Desember)
- [ ] Satu fitur penjelasan surplus, server-side, output terstruktur & tervalidasi
- [ ] Mengikuti AI_GUIDE.md
- **Syarat lulus:** penanganan error AI, tidak ada secret di client/repo

## Phase 4 — Provider layer dan Ariaseta (16–17 Desember)
- [x] Antarmuka provider + Gemini + LiteLLM + test dengan fetch palsu (2026-12-12)
- [ ] Ariaseta setelah dokumentasi resmi diverifikasi

## Phase 5 — Integrasi dan pengujian (18–20 Desember)
- [ ] Timeout, retry terbatas, fallback deterministik
- [ ] Uji skenario AI mati / lambat / respons tidak valid

## Phase 6 — Submission SPARK (21–24 Desember)
- [ ] Usability, stabilitas, keamanan
- [ ] Dokumentasi final, data demo ditandai sebagai contoh
- [ ] Naskah demo & materi submission

## Masalah yang belum selesai

1. Folder home `C:\Users\ASUS` masih berupa repo Git terpisah (remote `toktok-app-clone`) yang
   melihat `.ssh`, `.aws`, dll. Di luar cakupan FoodLoop; keputusan pemilik.
2. **Warning build:** Next.js mengabaikan `package-lock.json` di `C:\Users\ASUS`
   ("outside the current Git repository"). Build tetap lulus.
3. Belum ada framework test dan script `test`.
4. Fitur Reports belum dijadwalkan di roadmap resmi.
5. `tsconfig.tsbuildinfo` muncul di root (hasil `tsc`), sudah diabaikan `.gitignore`.
6. Halaman 404 masih memakai teks bawaan Next.js (Inggris). Perlu `src/app/not-found.tsx`
   berbahasa Indonesia; ditunda karena itu file baru di luar perbaikan bug.

Terselesaikan: bahasa UI ditetapkan Indonesia (`lang="id"`); konten template diganti;
script `typecheck` ditambahkan; font Geist kini benar-benar dipakai (bug `globals.css`).
