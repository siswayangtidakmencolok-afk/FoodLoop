# Changelog

Hanya berisi perubahan yang benar-benar terjadi. Format: tanggal, perubahan, alasan.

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
