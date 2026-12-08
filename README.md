# FoodLoop AI

FoodLoop AI adalah proyek konsep untuk membantu usaha makanan kecil dan komunitas mencatat
persediaan makanan dan memahami potensi surplus, agar keputusan soal stok bisa diambil
sebelum makanan terbuang.

## Status

**Phase 0 — Project Foundation.** Yang sudah ada:

- Dashboard, sidebar, dan navigasi
- Halaman Inventory, Waste Insights, dan AI Assistant (masih kosong)
- Loading state dan error state dasar

Belum ada: pencatatan persediaan, perhitungan insight, dan fitur AI. FoodLoop belum
terbukti mengurangi food waste. Jadwal lengkap ada di [docs/foodloop/ROADMAP.md](docs/foodloop/ROADMAP.md).

## Teknologi

Next.js 16.5 (App Router, Turbopack), React 19, TypeScript (strict), Tailwind CSS 4, ESLint.

## Menjalankan

Prasyarat: Node.js dan npm.

```bash
npm install
npm run dev        # http://localhost:3000
```

Pemeriksaan:

```bash
npm run typecheck  # tsc --noEmit
npm run lint
npm run build
```

## Dokumentasi

Lihat [docs/foodloop/](docs/foodloop/README.md): roadmap, checklist fase, tools, panduan AI, dan changelog.
