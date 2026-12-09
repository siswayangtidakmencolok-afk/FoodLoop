# Changelog

Hanya berisi perubahan yang benar-benar terjadi. Format: tanggal, perubahan, alasan.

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
