# Panduan AI FoodLoop

Dua bagian: (A) aturan asisten AI yang membantu **pengembangan**, dan
(B) aturan fitur AI **di dalam produk** FoodLoop.

## A. Aturan AI saat membantu pengembangan

- Baca `docs/foodloop/` dan `AGENTS.md` sebelum bekerja; kerjakan satu tugas kecil di fase aktif.
- Jangan mengarang fitur, hasil test, statistik, atau status implementasi.
- Jangan membaca/menampilkan isi `.env`, token, API key, credential, atau private key.
- Jangan memasang dependency, menghapus file, atau mengubah konfigurasi Git/push tanpa izin.
- Jelaskan penyebab bug sebelum memperbaiki; pilih solusi paling sederhana.
- Jalankan `npx tsc --noEmit`, `npm run lint`, `npm run build` (dan test bila ada) sebelum menyatakan berhasil.
- Catat perubahan penting di CHANGELOG.md; berhenti setelah tugas selesai.

## B. Aturan AI di dalam produk

Status: **belum diimplementasikan**. Dokumen ini adalah aturan yang wajib diikuti saat
fitur AI dibangun (Phase 3 ke atas).

## Tujuan

Membantu pengguna memahami data persediaan makanan mereka dan memberi rekomendasi
untuk mengurangi pemborosan — misalnya prioritas pemakaian, item berisiko, atau ringkasan
dalam bahasa sederhana.

## Data yang boleh digunakan

- Data inventory milik pengguna yang dikirim secara eksplisit dalam permintaan
  (nama item, jumlah, satuan, kategori, tanggal kedaluwarsa, catatan).
- Hasil perhitungan deterministik dari Waste Insights (Phase 2).
- Pertanyaan pengguna saat itu.

Tidak boleh: data pengguna lain, data dari luar aplikasi yang tidak diverifikasi, atau secret.

## Batasan wajib

1. **Tidak mengarang data.** AI tidak boleh membuat jumlah makanan, tanggal, harga, atau
   informasi persediaan yang tidak ada di input.
2. **Menyatakan bila data tidak cukup.** Jika data kosong, tidak lengkap, atau tidak relevan,
   AI harus mengatakannya, bukan menebak.
3. **Tidak mengubah data tanpa persetujuan.** AI hanya boleh *mengusulkan* perubahan;
   perubahan data terjadi lewat aksi jelas yang dikonfirmasi pengguna.
4. **Tetap pada topik.** Fokus pada pengelolaan makanan dan pengurangan pemborosan;
   permintaan di luar itu ditolak dengan sopan.
5. **Perhitungan oleh kode.** Angka (total, selisih hari, jumlah item kedaluwarsa) dihitung
   kode deterministik; AI menjelaskan, bukan menghitung ulang.
6. **Bukan nasihat keamanan pangan resmi.** Untuk kelayakan konsumsi, AI menyarankan
   pengecekan fisik dan pedoman resmi.

## Aturan teknis

- Panggilan AI hanya dari server. API key di environment variable server,
  **tidak pernah** memakai prefix `NEXT_PUBLIC_` dan tidak masuk repository.
- Output AI terstruktur (JSON dengan skema) dan divalidasi sebelum ditampilkan.
- Bila AI gagal/timeout, aplikasi tetap berjalan dan menampilkan insight deterministik.
- Hasil AI ditandai jelas sebagai hasil AI di UI.
