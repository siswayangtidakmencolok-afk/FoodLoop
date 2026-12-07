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
- [ ] Pemilik project meninjau dan menyetujui dokumentasi
- [ ] Keputusan atas masalah kritis #1 (lokasi repo git)

**Syarat lulus:** dua item terakhir selesai.

## Phase 1 — Stable Application Foundation
- [ ] Repo git khusus untuk folder FoodLoop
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

1. **(Kritis) Repo git berada di `C:\Users\ASUS`, bukan di `FoodLoop`.** Folder home
   (berisi `.ssh`, `.aws`, `.claude.json`, dll.) ter-track sebagai satu repo, dan `FoodLoop/`
   masih untracked di dalamnya. Commit/push sembarangan berisiko membocorkan kredensial.
   Rekomendasi: `git init` di dalam `FoodLoop` (dan menangani repo home secara terpisah oleh pemilik).
2. **Warning build:** Next.js mendeteksi `package-lock.json` di `C:\Users\ASUS` dan menyarankan
   `turbopack.root`. Build tetap lulus.
3. **Konten template:** judul "Create Next App", halaman awal, README root, dan aset SVG masih bawaan template.
4. **Tidak ada script `typecheck` maupun `test`.**
5. `lang="en"` di layout; perlu diputuskan bahasa UI (Indonesia/Inggris).
