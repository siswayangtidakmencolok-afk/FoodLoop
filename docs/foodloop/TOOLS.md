# Tools dan Teknologi

Diverifikasi dari `package.json`, `node_modules`, dan file konfigurasi pada 2026-12-07.
Tool baru hanya ditambahkan bila ada kebutuhan jelas pada fase terkait.

## 1. Sudah digunakan

| Tool | Versi | Fungsi | Alasan | Fase |
|---|---|---|---|---|
| Next.js (App Router, Turbopack) | 16.5.0 | Framework web, routing, build | Sudah menjadi dasar project; mendukung kode server untuk AI nanti | Semua |
| React / React DOM | 19.3.1 | UI | Bawaan Next.js | Semua |
| TypeScript | ^5 (`strict: true`) | Tipe statis | Mencegah bug data inventory | Semua |
| Tailwind CSS | 4.3.3 | Styling | Sudah terpasang dan dipakai di template | Semua |
| `@tailwindcss/turbopack` | 4.3.3 | Loader CSS Tailwind untuk Turbopack (di `next.config.ts`) | Menggantikan PostCSS; tidak ada `postcss.config` | Semua |
| ESLint + `eslint-config-next` | ^10 / 16.5.0 | Lint (core-web-vitals + typescript) | Bawaan template | Semua |
| `next/font` (Geist) | bawaan Next | Font | Bawaan template | Semua |
| Git + GitHub | — | Version control, remote `origin` | Repo sendiri sejak commit `fa3db2c` | Semua |
| npm | 11.3.0 | Package manager (`package-lock.json`) | Lockfile sudah ada | Semua |

Opsi Next.js aktif di `next.config.ts`: `cacheComponents: true`, `partialPrefetching: true`.

## 2. Tersedia tetapi belum benar-benar digunakan

| Item | Keterangan |
|---|---|
| `cacheComponents` / `partialPrefetching` | Aktif di config, tetapi belum ada data dinamis yang memanfaatkannya |
| Alias path `@/*` → `src/*` | Dikonfigurasi di `tsconfig.json`, belum dipakai |
| Aset `public/*.svg` | Aset template (Next/Vercel), bukan aset FoodLoop |

## 3. Direncanakan (belum terpasang)

| Tool | Fungsi | Fase | Status |
|---|---|---|---|
| Script `typecheck` (`tsc --noEmit`) | Pemeriksaan tipe terpisah | 1 | Direncanakan (tanpa dependency baru) |
| `localStorage` (API browser) | Penyimpanan lokal inventory | 2 | Direncanakan (tanpa dependency baru) |
| Framework unit test (mis. Vitest) | Test logika inventory & insight | 2 | Direncanakan — dipilih saat Phase 2 |
| Library validasi skema (mis. Zod) | Validasi input & output AI | 3/5 | Opsional — bisa ditulis manual dulu |
| SDK/API Gemini | Provider AI pertama | 5–6 | Direncanakan, server-side saja |
| Ariaseta | Provider AI alternatif | 6 | Opsional — menunggu verifikasi dokumentasi resmi |
| Database | Penyimpanan multi-perangkat | Belum dijadwalkan | Opsional — hanya bila penyimpanan lokal tidak cukup |
| Autentikasi | Akun pengguna | Belum dijadwalkan | Opsional — butuh database dulu |
