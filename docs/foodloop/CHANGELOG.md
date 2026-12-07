# Changelog

Hanya berisi perubahan yang benar-benar terjadi. Format: tanggal, perubahan, alasan.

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
