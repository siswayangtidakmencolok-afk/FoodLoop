# FoodLoop AI

> Status: **konsep / tahap awal (Phase 0)**. Belum ada fitur FoodLoop yang diimplementasikan.
> Aplikasi saat ini masih berupa template bawaan `create-next-app`.

## Apa itu FoodLoop AI

FoodLoop AI adalah proyek konsep untuk membantu usaha makanan kecil dan komunitas
mencatat persediaan makanan dan memahami potensi surplus, supaya keputusan soal stok
bisa diambil lebih awal sebelum makanan terbuang.

## Masalah yang ingin diselesaikan

- Persediaan makanan sering dicatat seadanya (ingatan, kertas, chat), sehingga sulit tahu
  barang apa yang mendekati kedaluwarsa.
- Surplus baru disadari ketika makanan sudah tidak layak.
- Pemilik usaha kecil jarang punya waktu untuk menganalisis data stok sendiri.

FoodLoop **belum** terbukti mengurangi food waste. Klaim dampak hanya boleh dibuat setelah
ada implementasi dan data pendukung.

## Tujuan utama AI

Membantu pengguna **memahami data persediaan mereka sendiri** dan mengambil keputusan yang
lebih baik (misalnya: barang mana yang perlu dipakai lebih dulu). AI bukan chatbot umum.
Perhitungan sederhana (jumlah, tanggal, selisih hari) dilakukan oleh kode deterministik,
bukan AI. Lihat [AI_GUIDE.md](AI_GUIDE.md).

## Target pengguna

- Usaha makanan kecil: warung, katering rumahan, kedai kopi, toko roti.
- Komunitas: dapur umum, bank makanan lokal, kelompok berbagi makanan.

## Fitur inti (rencana)

| Fitur | Deskripsi | Status |
|---|---|---|
| Food Inventory | Tambah, lihat, edit, hapus data makanan | Direncanakan (Phase 2–3) |
| Waste Insights | Ringkasan deterministik: mendekati kedaluwarsa, surplus | Direncanakan (Phase 4) |
| AI Assistant | Penjelasan & rekomendasi berbasis data pengguna | Direncanakan (Phase 5–7) |
| Reports | Laporan sederhana yang mudah dibaca | Direncanakan (setelah Phase 4) |

## Teknologi saat ini (terverifikasi 2026-12-07)

- Next.js 16.5.0 (App Router, Turbopack), React 19.3.1, TypeScript 5 (`strict`)
- Tailwind CSS 4.3.3 via `@tailwindcss/turbopack`
- ESLint 10 + `eslint-config-next` 16.5.0

Belum ada: database, autentikasi, API AI, framework test. Rincian di [TOOLS.md](TOOLS.md).

## Repository

- Repo Git sendiri di root folder `FoodLoop` (branch `main`), remote `origin` → GitHub `FoodLoop`.
- Lokasi saat ini: `C:\Users\ASUS\FoodLoop`. Rencana pindah ke `C:\Projects\FoodLoop` belum dilakukan.

## Cara menjalankan

Prasyarat: Node.js (diverifikasi dengan v24.1.0) dan npm (11.3.0).

```bash
cd FoodLoop
npm install
npm run dev      # http://localhost:3000
npm run lint     # ESLint
npx tsc --noEmit # typecheck (belum ada script khusus)
npm run build    # production build
```

Belum ada script `test`.

## Dokumentasi lainnya

- [ROADMAP.md](ROADMAP.md) — fase pengembangan dari fondasi sampai AI
- [PHASES.md](PHASES.md) — checklist kerja, testing, debugging, dan syarat lulus tiap fase
- [TOOLS.md](TOOLS.md) — tools yang dipakai, tersedia, dan direncanakan
- [AI_GUIDE.md](AI_GUIDE.md) — tujuan dan batasan AI
- [CHANGELOG.md](CHANGELOG.md) — catatan perubahan dan keputusan teknis
