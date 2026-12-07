# Checklist Fase

Tanda: `[x]` selesai dan diverifikasi, `[ ]` belum.

## Checklist umum setiap tugas

- [ ] Tujuan tugas jelas dan kecil
- [ ] File relevan sudah diperiksa
- [ ] Perubahan minimal; alasan tiap file dijelaskan
- [ ] `npx tsc --noEmit` lulus
- [ ] `npm run lint` lulus
- [ ] `npm run build` lulus (jika menyentuh kode aplikasi)
- [ ] Test lulus (setelah framework test ada)
- [ ] CHANGELOG.md diperbarui untuk perubahan penting

## Checklist debugging

- [ ] Reproduksi bug dengan langkah yang jelas
- [ ] Catat pesan error lengkap
- [ ] Jelaskan penyebab sebelum memperbaiki
- [ ] Perbaiki dengan perubahan terkecil
- [ ] Verifikasi ulang + tambah test bila memungkinkan
- [ ] Catat di CHANGELOG.md

## Phase 0 — Audit and Documentation
- [x] Audit struktur folder, konfigurasi, dan script
- [x] Jalankan typecheck, lint, build (semua lulus, 2026-12-07)
- [x] Buat `docs/foodloop/`
- [x] Repo Git khusus FoodLoop dibuat dan sinkron dengan `origin/main` (diverifikasi ulang 2026-12-07)
- [x] Audit ulang: kode aplikasi masih template, tidak ada file `.env`/`.pem`/`.key` di project
- [x] Typecheck, lint, build lulus ulang (2026-12-07)
- [ ] Pemilik project meninjau dan menyetujui dokumentasi

**Syarat lulus:** item terakhir selesai.
**Status:** sebagian — menunggu persetujuan pemilik project.

## Phase 1 — Stable Application Foundation
- [ ] (Opsional) Pindahkan folder ke `C:\Projects\FoodLoop`
- [ ] Hilangkan warning lockfile/root Turbopack
- [ ] Tambah script `typecheck`
- [ ] Ganti metadata & halaman template dengan kerangka FoodLoop
- [ ] Layout + navigasi dasar ke halaman kosong yang jujur
- **Testing:** dev, lint, typecheck, build lulus tanpa warning; navigasi dicek manual di browser
- **Syarat lulus:** semua item di atas

## Phase 2 — Inventory Foundation
- [ ] Tipe `FoodItem` didefinisikan
- [ ] Tambah / lihat / edit / hapus
- [ ] Modul penyimpanan lokal terpisah dari UI
- [ ] Framework test dipasang; unit test logika inventory
- **Syarat lulus:** CRUD bekerja, data bertahan setelah refresh, test lulus

## Phase 3 — Validation and Persistence
- [ ] Validasi field wajib, angka, tanggal
- [ ] State kosong
- [ ] Pemulihan data tersimpan yang rusak / versi lama
- **Syarat lulus:** test validasi & pemulihan lulus

## Phase 4 — Deterministic Waste Insights
- [ ] Fungsi murni insight + unit test (termasuk data kosong)
- [ ] Tampilan ringkasan & laporan sederhana
- **Syarat lulus:** angka dapat diverifikasi test

## Phase 5 — AI Assistant
- [ ] Satu fitur AI, server-side, output terstruktur & tervalidasi
- [ ] Mengikuti AI_GUIDE.md
- **Syarat lulus:** penanganan error AI, tidak ada secret di client/repo

## Phase 6 — AI Provider Abstraction
- [ ] Antarmuka provider + implementasi pertama + mock untuk test
- [ ] (Opsional) Ariaseta setelah dokumentasi resmi diverifikasi

## Phase 7 — Integration and Reliability
- [ ] Timeout, retry terbatas, fallback deterministik
- [ ] Uji skenario AI mati / lambat / respons tidak valid

## Phase 8 — Final Testing and Hackathon Preparation
- [ ] Usability, stabilitas, keamanan
- [ ] Dokumentasi lengkap, data demo ditandai sebagai contoh
- [ ] Naskah demo & materi submission

## Masalah yang belum selesai

1. **Teratasi untuk FoodLoop:** FoodLoop kini punya repo Git sendiri. **Masih terbuka di luar project:**
   folder home `C:\Users\ASUS` tetap merupakan repo Git (remote `toktok-app-clone`) yang melihat
   `.ssh`, `.aws`, dll. Itu keputusan pemilik dan di luar cakupan FoodLoop.
2. **Warning build:** Next.js masih mengabaikan `package-lock.json` di `C:\Users\ASUS`
   ("outside the current Git repository"). Build tetap lulus; hilang jika folder dipindah
   atau lockfile home ditangani.
3. **Konten template:** judul "Create Next App", halaman awal, README root, dan aset SVG masih bawaan template.
4. **Tidak ada script `typecheck` maupun `test`.**
5. `lang="en"` di layout; perlu diputuskan bahasa UI (Indonesia/Inggris).
6. `tsconfig.tsbuildinfo` muncul di root (hasil `tsc`), sudah diabaikan `.gitignore`.
