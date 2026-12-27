## 2026-12-23 — Dashboard: implementasi desain Stitch dengan data nyata (branch `feature/ui-redesign-stitch`)

### Diubah
- `src/app/globals.css`: token desain Stitch Dashboard (prefiks `fl-`) + utilitas reusable
  (`dash-card`, `dash-panel`, `dash-chip*`, `dash-btn-*`, `dash-table`, `dash-bar-*`) tanpa
  menyentuh token oranye lama yang masih dipakai halaman lain.
- `src/lib/dashboard-view.ts` (baru): view-model murni dari Inventory; memetakan metrik,
  baris "terakhir ditambahkan", kartu prioritas (reuse `buildReport`), komposisi kategori,
  surplus berisiko per satuan, dan catatan pola satu kalimat. Tanpa data contoh.
- `src/components/dashboard-view.tsx`: ditulis ulang mengikuti referensi
  `design/stitch/dashboard/{desktop,mobile}.html` (banner editorial, strip 3 metrik dengan
  `dl`, tabel terakhir-ditambahkan responsif, grid 7/5 intelijensi vs prioritas, state
  loading/empty/storage-unavailable). Bagian referensi yang membutuhkan data yang tidak
  dimiliki aplikasi (tren waste 8 minggu, riwayat Food Check, log aktivitas, akun pengguna)
  tidak dipalsukan; digantikan komposisi kategori dan risiko per satuan yang deterministik.
- `src/app/page.tsx`: judul halaman kini h1 tunggal di banner dashboard.
- `tests/dashboard-view.test.ts` (baru): metrik dari tanggal nyata, label jendela
  (lewat/hari ini/segera/jauh/tanpa tanggal), urutan dan batas baris terbaru, batas 3 kartu
  prioritas, persentase kategori, agregasi risiko per satuan, dan kasus inventory kosong.

### Verifikasi
- `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `git diff --check`:
  hasil aktual dicatat pada laporan pengerjaan; tidak ada commit/push.



## 2026-12-23 — Food Vision V3: verifikasi runtime nyata + dependensi tes service (branch `feature/food-vision-dataset`)

### Masalah yang ditemukan
- venv `food-vision-runtime` tidak memuat `pytest`, `httpx`, `PyYAML`, sehingga suite tes
  service/entrypoint tidak bisa dijalankan pada interpreter manapun di mesin ini.
- `ml/food-vision/requirements.txt` tidak menyebut `httpx` yang diimpor
  `fastapi.testclient` pada `tests/test_service.py` dan `tests/test_vercel_entrypoint.py`.

### Diubah (minimal)
- `ml/food-vision/requirements.txt`: baris `httpx>=0.27` + komentar penunjuk ke
  `service/requirements.txt` untuk dependensi runtime inferensi. File root tetap set audit
  dataset tanpa torch.
- venv runtime (di luar repo): `pip install pytest httpx PyYAML`. Tidak mengubah isi repo.

### Bukti nyata yang dijalankan (interpreter venv runtime, bukan mock)
- SHA-256 model ONNX lokal `48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729`
  — identik dengan `DEFAULT_SHA256` di `service/fetch_model.py` dan `main.py`.
- SHA-256 checkpoint `12a4973d440816d58153f71abf492cb6bdba1feed2f90026b8eabb299434226c`
  cocok dengan `freeze_manifest.json` run epoch-3.
- Kontrak sesi ONNX dibaca langsung dari `onnxruntime`: input bernama `images` dengan shape
  `[batch_size,3,224,224]` `tensor(float)`; output bernama `logits` shape `[batch_size,3]`
  `tensor(float)`; provider `CPUExecutionProvider`. Kode memakai nama dari sesi
  (`session.get_inputs()[0].name` / `get_outputs()[0].name`), tidak hardcode.
- Preprocessing adapter: Resize(256, sisi pendek) → CenterCrop(224) → RGB → /255 →
  normalisasi ImageNet (mean 0.485/0.456/0.406, std 0.229/0.224/0.225) → CHW float32 —
  sesuai konvensi eval MobileNetV3 yang tercatat di metadata training.
- Class order jalur ONNX dan PyTorch kini sama-sama `fresh=0, rotten=1, semi_fresh=2`
  (resolve_v3_class_order memakai mapping checkpoint); dikonfirmasi ulang hari ini.
- Smoke foto nyata `models/foodvision-v2/test-images/terong.jpg` (60.046 byte):
  adapter ONNX → `predicted_class=fresh`, `raw_confidence=0.878916`
  (fresh 0,8789 / rotten 0,1170 / semi_fresh 0,0041), uncertainty `low`, 4 limitations.
- Jalur service FastAPI (`service/app.py`): `/health` 200 `model_loaded=true`;
  `/predict` 200 prediksi identik, `inference_time_ms=42,74`; file rusak → 400
  `invalid_image`.
- Jalur entrypoint Vercel (`main.py` → `app`): `/health` 200 `model_loaded=true`;
  `/predict` 200 `fresh` `0.878916` — sama persis dengan adapter langsung (kesetaraan
  entrypoint ↔ adapter diverifikasi numerik, bukan asumsi).
- pytest (`-q`) dengan interpreter venv: **122 passed, 0 failed** (59 pada
  service/entrypoint/fetch/onnx/inference/labels; 63 pada sisa modul dataset) — angka yang
  sama dengan entri sebelumnya kini benar-benar dijalankan ulang di mesin ini.

### Belum terbukti / langkah verifikasi Production berikutnya
- Aset GitHub Release `food-vision-v3-model-v1.0.0/foodloop_model_v3.onnx` belum dicek
  keberadaannya (butuh jaringan); pin SHA sudah siap memvalidasinya saat Build Command.
- Deploy terpisah sebagai project Vercel Root Directory `ml/food-vision` (entrypoint
  `main:app`, Build Command `python main.py --fetch-model`, `maxDuration` 60, framework
  preset `fastapi`), lalu set `FOOD_VISION_CLOUD_URL` (dan `FOOD_VISION_API_KEY` bila
  dipakai) pada environment Vercel Next.js.
- E2E browser Food Check → `/api/food-vision/predict` menunggu URL cloud nyata; klaim
  Production hanya boleh diberikan setelah pengujian itu lulus.

## 2026-12-23 - Food Vision V3: build step Vercel dipisah dari import runtime + guard bundle (tanpa commit/push/deploy) (branch `feature/food-vision-dataset`)

### Akar masalah
- Build step `python main.py --fetch-model` sebelumnya mengimpor `fastapi`, `onnxruntime`, dan `service.app`
  hanya untuk mengunduh satu berkas. Vercel menjalankan Build Command sebagai langkah terpisah dari import
  fungsi, sehingga kegagalan import runtime (wheel tidak cocok dengan Python 3.12, dsb.) akan muncul sebagai
  "Model provisioning failed" dan menyembunyikan penyebab sebenarnya.
- `vercel.json` hanya mengandalkan deteksi framework otomatis, dan tidak ada `.vercelignore`. Vercel tidak
  melakukan tree-shaking untuk Python, sehingga cache uji dan artefak offline ikut masuk bundle.
- `.vercelignore` sempat dirancang untuk mengecualikan `artifacts/`; itu justru membatalkan alur build â†’
  runtime yang menjadi alasan build step ada.

### Diubah
- `ml/food-vision/main.py`: import `fastapi`, `onnxruntime`, dan `service.app` dipindah ke
  `_create_runtime_app()` / `_load_onnx_model()`, dan blok `__main__` (dispatch `--fetch-model`) diletakkan
  **di atas** `app = _create_runtime_app()`. Import tingkat modul kini hanya standard library + `service.fetch_model`.
- `ml/food-vision/tests/test_vercel_entrypoint.py`: fixture `stubbed_model` mem-patch seam baru
  `_load_onnx_model` (bukan `load_onnx_model` yang sudah tidak ada di tingkat modul), plus tes regresi baru
  yang menjalankan `--fetch-model` di subprocess dan menegaskan `fastapi`, `onnxruntime`, dan `service.app`
  tidak masuk `sys.modules`. Suite menjadi 122 tes.
- `ml/food-vision/vercel.json`: tambah `"framework": "fastapi"` (nilai ini ada di enum skema resmi Vercel)
  agar deteksi tidak diinferensi.
- `ml/food-vision/.vercelignore` (baru): mengecualikan `tests/`, `notebooks/`, `scripts/`, `configs/`, cache,
  dan virtualenv. `artifacts/` **tidak** dikecualikan karena berkas model hasil build harus ikut bundle;
  `src/` tetap disertakan karena `food_vision.onnx_inference` diimpor saat runtime.
- `ml/food-vision/README.md`: Framework Preset menjadi `fastapi`, baris `.vercelignore` di tabel berkas,
  penjelasan pemisahan import build/runtime, dan catatan bahwa Vercel tidak melakukan tree-shaking Python.

### Verifikasi
- `python -m pytest tests/ -q` di `ml/food-vision`: **122 passed**.
- Simulasi build di salinan bersih tanpa `artifacts/`: `python main.py --fetch-model` â†’ exit 0, berkas
  6.093.357 byte tertulis di `artifacts/`.
- Runtime pada salinan tersebut: `/health` 200 dengan `model_loaded: true`, `/predict` 200
  (`class_order` `fresh, rotten, semi_fresh`), unggahan > 4 MB â†’ 413, berkas bukan gambar â†’ 400.
- Fallback bundle read-only (tanpa `artifacts/`): model diunduh ke direktori temp, `/health` 200, dan dengan
  `FOOD_VISION_API_KEY` diset: tanpa auth 401, Bearer benar 200, Bearer salah 401.
- JSON `/predict` asli diterima oleh `parseFoodVisionPrediction` dari `src/lib/food-vision-client.ts`
  (dijalankan lewat harness Node repo): kunci `class_scores` `fresh, rotten, semi_fresh`, `is_calibrated: false`,
  4 limitations, jumlah skor 1,000000.
- Model tidak di-commit; tidak ada secret yang dicetak; Next.js, AI Assistant, RAG, Inventory, dan
  Waste Insights tidak disentuh.

## 2026-12-23 - Food Vision V3: deployment sebagai proyek Vercel Python Runtime terpisah (tanpa commit/push/deploy) (branch `feature/food-vision-dataset`)

### Akar masalah
- Render Free tidak dapat diprovisikan karena verifikasi kartu pembayaran belum selesai, sehingga service
  FastAPI + ONNX belum punya host.
- Service belum bisa dijalankan apa adanya di Vercel Python Runtime: runtime mengimpor variabel `app` dari file
  entrypoint, bukan menjalankan `uvicorn` lewat Start command seperti Render.
- Berkas sistem fungsi Vercel **read-only kecuali `/tmp`**, sementara model 6,09 MB tidak ada di Git
  (`.gitignore` mengecualikan `*.onnx` dan `ml/food-vision/artifacts/`). Tanpa langkah build, model tidak akan
  pernah ada di dalam bundle.
- `ml/food-vision/requirements.txt` adalah set audit dataset untuk laptop (Pillow, PyYAML, NumPy, pytest),
  sehingga tidak boleh menjadi manifest fungsi inferensi. Vercel memilih manifest dengan urutan
  `pyproject.toml` → `Pipfile.lock` → `Pipfile` → `requirements.txt`, jadi `requirements.txt` akan terpakai bila
  tidak ada `pyproject.toml`.

### Diubah
- `ml/food-vision/main.py` (baru): entrypoint Vercel. Menyediakan `app` tingkat modul lewat
  `create_app(model_loader=load_verified_onnx_model)`, serta `model_url()`, `model_sha256()`,
  `resolve_onnx_path()` (env → `artifacts/` → `tempfile.gettempdir()`), `verified_or_downloaded()`,
  `ensure_onnx_file()` (fallback ke `/tmp` bila bundle read-only), `load_verified_onnx_model()`, dan
  `_build_model()` untuk mode `--fetch-model`. `service/app.py` tetap satu-satunya sumber kebenaran endpoint.
- `ml/food-vision/service/fetch_model.py`: badan unduhan dipecah menjadi `sha256_of()` dan
  `download_verified()` agar build step dan runtime memakai verifikasi SHA-256 yang sama.
  `main()` dan kontrak exit code (0 sukses, 1 gagal) tidak berubah, begitu juga `DEFAULT_SHA256` dan
  `DEFAULT_DEST`.
- `ml/food-vision/pyproject.toml` (baru): `requires-python = "~=3.12.0"`, dependency runtime
  (fastapi, uvicorn, onnxruntime, python-multipart, Pillow, numpy — tanpa torch/pytest), `[tool.vercel]
  entrypoint = "main:app"`, dan `[tool.vercel.scripts] build = "python main.py --fetch-model"`.
- `ml/food-vision/vercel.json` (baru): `functions["main.py"].maxDuration = 60` dan `excludeFiles` untuk
  `tests/`, `notebooks/`, `scripts/`, `configs/`.
- `ml/food-vision/tests/test_vercel_entrypoint.py` (baru, 22 tes): kontrak `app` (`/health`, `/predict`, auth
  Bearer), default URL rilis + override env, default/override SHA-256, presedensi `resolve_onnx_path()`,
  verifikasi berkas yang sudah ada, penggantian berkas korup, `ValueError` tanpa sisa `.part`, fallback `/tmp`
  saat bundle read-only, serta exit code `_build_model()`. Semua unduhan memakai URI `file://`, tanpa jaringan.
- `ml/food-vision/README.md`: bagian "Vercel Python Runtime deployment (standalone project)" — setelan proyek,
  tabel environment variable, alur model dari build ke runtime, batas 4,5 MB body, versi Python 3.12, dan
  cold start pertama.
- `docs/foodloop/CHANGELOG.md`: entri ini.

### Catatan
- Tidak ada perubahan pada Next.js (UI, API, `src/lib/food-vision-client.ts`), AI Photo Analysis, AI Assistant,
  RAG, Inventory, atau Waste Insights. Tidak ada dependency baru. Berkas ONNX tidak masuk Git.
- Service FastAPI diverifikasi end-to-end di lokal dengan model asli: `/health` 200 (`model_loaded: true`,
  `providers: ["CPUExecutionProvider"]`), `/predict` 200 dengan `class_order: ["fresh", "rotten",
  "semi_fresh"]`, unggahan > 4 MB → `413 image_too_large`, berkas non-gambar → `400 invalid_image`.
- Build Command diverifikasi terhadap aset rilis asli: 6.093.357 byte, SHA-256
  `48ade9fd874928b2ccf5083405cb0041d69c78d9bed97228b0a6f85b8f9f0729`.
- Sisa risiko: batas body Vercel 4,5 MB berdekatan dengan batas unggah 4 MB + overhead multipart; interpreter
  lokal 3.10 berbeda dari 3.12 yang dipakai Vercel; setiap instance baru memverifikasi ulang hash model.
- Belum ada commit, push, atau deploy.

## 2026-12-23 - Food Check: implementasi desain Stitch (mobile + desktop terpisah) (branch `feature/food-vision-dataset`)

### Akar masalah
- Halaman `/food-check` hanya memakai satu layout (kolom tunggal `max-w-3xl`) sehingga referensi mobile dan
  desktop di `design/stitch/food-check/` tidak terwakili; memperbesar layout mobile bukan desain desktop.
- Panel input (kamera/upload) dan panel hasil berada dalam satu tumpukan linear, sehingga di desktop tidak ada
  area kerja yang tetap terlihat saat membaca hasil yang panjang.

### Diubah
- `src/app/globals.css`: menambahkan blok CSS ber-scope `.food-check` / `.fc-*` (setelah media query 760px) —
  grid 1 kolom di mobile, `minmax(0,5fr) minmax(0,7fr)` pada >=1024px; kolom workspace `position: sticky`
  (`top: 5.5rem`) di desktop; `order:-1` untuk tab kamera di mobile sehingga kamera lebih dulu di mobile dan
  upload lebih dulu di desktop; gaya kartu, tablist, drop zone (`[data-dragging="true"]`), viewport 4/3,
  meter, pill status, spinner, `details`, serta guard `prefers-reduced-motion`.
- `src/components/food-image/food-image-check.tsx`: rewrite layout menjadi kolom workspace (tab Kamera/Upload,
  viewfinder/preview, drop zone, aksi) + kolom hasil (panduan kosong, kartu analisis AI, kartu aksi, `details`
  keterbatasan, catatan pemeriksaan fisik, status/error Food Vision V3). Menambahkan state `mode` dan
  `dragging`, handler `acceptFile()` (dipakai bersama `choose()` dan `drop()`), ikon SVG inline, banner
  kategori tidak didukung dan confidence rendah.
- `src/app/food-check/page.tsx`: header dua kolom khusus halaman (`max-w-[1200px]`, judul + deskripsi,
  disclaimer rata kanan pada `lg`). `metadata.title` tetap `"Cek Foto Makanan"`.

### Catatan
- Semua perilaku dipertahankan: validasi tipe/ukuran 4 MB, pratinjau, `POST /api/food-image/analyze`,
  `POST /api/food-vision/predict` dengan tunggu `warming_up` + satu retry, reset, dan pesan error Indonesia.
- Tidak ada perubahan backend, API, model, mapping kelas (`fresh, rotten, semi_fresh`), AI Assistant, RAG,
  Inventory, atau Waste Insights. Tidak ada dependency baru. File di `design/stitch/` tidak diubah.
- Tidak ada stage/commit/push/deploy untuk perubahan halaman ini.

## 2026-12-23 - Food Vision V3: perbaikan kesiapan deployment Render Free (tanpa deploy) (branch `feature/food-vision-dataset`)

### Akar masalah
- `service/app.py` membaca `PORT` hanya sebagai string mentah: nilai kosong atau non-numerik dari platform
  akan membuat `uvicorn.run(port=...)` gagal saat Start command, bukan jatuh ke default.
- Service hanya memuat model bila `FOOD_VISION_ONNX_PATH` di-set, padahal `service/fetch_model.py` menulis
  ke `artifacts/foodloop_model_v3.onnx`. Deployment yang mengandalkan build step akan tampil `503
  model_unavailable` tanpa konfigurasi tambahan.
- Client memakai timeout inferensi 10 detik, sementara Render Free butuh ~60 detik untuk bangun dari
  spin-down. Menaikkan timeout ke 90 detik akan melewati batas durasi fungsi Vercel, jadi bukan solusi.
- Parameter `probeHealth` bersifat opt-out (`!== false`), sehingga setiap pemanggilan client lokal ikut
  melakukan probe `/health` yang tidak perlu.

### Diubah
- `ml/food-vision/service/app.py`: `resolve_port(env)` (trim, non-numerik, `0`, `>65535` → default 8000),
  `DEFAULT_ONNX_PATH = artifacts/foodloop_model_v3.onnx` yang identik dengan `fetch_model.DEFAULT_DEST`,
  lifespan selalu mencoba memuat model (kegagalan dicatat di `load_error` untuk `/health`), dan `__main__`
  memakai `uvicorn.run(app, host="0.0.0.0", port=resolve_port())`.
- `src/lib/food-vision-client.ts`: kode error `warming_up` + `retryAfterSeconds`, probe fail-fast
  `probeFoodVisionService()` (2.5 s) yang membedakan `ready` / `warming_up` / `unavailable`, konstanta
  `COLD_START_PROBE_BUDGET_MS` dan `MAX_REQUEST_BUDGET_MS` (12.5 s), serta `probeHealth` menjadi opt-in
  (`=== true`) sehingga target lokal tetap satu request. Sekaligus merapikan `apiKey: isProd ? apiKey :
  apiKey` menjadi `apiKey`.
- `src/app/api/food-vision/predict/route.ts`: `export const maxDuration = 30` (dibatasi, bukan dinaikkan ke
  batas platform), probe hanya untuk target `cloud`, `warming_up` → 503 + header `Retry-After`.
- `src/components/food-image/food-image-check.tsx`: `classifyV3(attempt)` menunggu `Retry-After` (maks 20
  detik) **di browser** lalu mencoba sekali lagi, sehingga cold start tidak pernah memakan waktu fungsi.
- `ml/food-vision/tests/test_service.py`: mengganti assertion berbasis string sumber dengan tes nyata untuk
  `resolve_port` (default, valid, whitespace, `abc`, `0`, `65536`, `-1`), binding `0.0.0.0` + `resolve_port()`,
  kesamaan `DEFAULT_ONNX_PATH == fetch_model.DEFAULT_DEST`, fallback saat env kosong, dan override env.
- `tests/food-vision-client.test.ts`: 11 tes baru — probe `warming_up`/`unavailable`/`ready`, header Bearer
  pada probe, `warming_up` mengembalikan `retryAfterSeconds` **tanpa** membuka request inferensi,
  `model_unavailable` tidak di-retry, `probeHealth` opt-in, route 503 + `Retry-After`, route lokal tanpa
  probe, dan batas `MAX_REQUEST_BUDGET_MS < maxDuration * 1000` dengan `maxDuration < 60`.
- `ml/food-vision/README.md`: `FOOD_VISION_ONNX_PATH` menjadi opsional (default
  `artifacts/foodloop_model_v3.onnx`), catatan fallback `PORT`, bagian **Cold start and the Vercel function limit**
  (probe 2.5 s → `warming_up` → retry di browser), dan **Known limits** diperbarui.

### Catatan
- Tidak ada perubahan model, dataset, mapping kelas (`fresh, rotten, semi_fresh`), atau kode AI/RAG.
- Tidak ada dependency baru, tidak ada perubahan environment Production. Tidak ada stage/commit/push/deploy.
- Blocker yang masih ada: model ONNX tetap tidak masuk Git sehingga butuh host HTTPS (`FOOD_VISION_MODEL_URL`),
  dan `service/requirements.txt`, `service/fetch_model.py`, `tests/test_fetch_model.py` masih untracked.

## 2026-12-23 - Food Vision V3: koreksi dokumentasi hasil evaluasi Phase 5C (branch `feature/food-vision-dataset`)

### Akar masalah (dokumentasi, bukan kode)
- Tabel Phase 5C di `ml/food-vision/README.md` melaporkan accuracy 0.9555 / macro-F1 0.9554, yaitu hasil
  pengukuran pada `prepared-v2/val.csv` (2.113 baris). Split itu tidak sama dengan split validasi yang
  dipakai checkpoint, sehingga angkanya tidak sebanding dengan `best_validation_macro_f1` (0.9063) dan
  rawan disalah kutip sebagai metrik resmi model.
- Urutan kelas sudah terverifikasi empiris pada 1.942 gambar, tetapi README belum mencatat sumber angka,
  belum mencatat kesesuaian prediksi ONNX dengan CSV run, dan belum menyebut keterbatasan provenance ekspor.

### Diubah
- `ml/food-vision/README.md`:
  - Tabel hasil diukur ulang pada split validasi run `frozen-epoch3-20261219` (1.942 gambar):
    urutan `('fresh','rotten','semi_fresh')` accuracy **0.907312** / macro-F1 **0.905318**, sedangkan
    `CANONICAL_LABELS` 0.325438 / 0.325914. Urutan terbukti `fresh=0, rotten=1, semi_fresh=2`.
  - Tabel **Provenance of these numbers** memetakan setiap angka ke `validation_inference_cpu.json`
    (`validation_samples`, `accuracy`, `macro_f1`, `class_order`) dan ke `validation_predictions_cpu.csv`,
    plus SHA-256 ONNX/checkpoint/CSV yang dipakai.
  - Kesesuaian prediksi ONNX vs `validation_predictions_cpu.csv`: **1.942/1.942 = 1.0000**; confusion matrix
    identik digit-per-digit `[[581,6,61],[2,658,11],[60,40,523]]`.
  - Bagian **Provenance limitation (open)**: script ekspor ONNX tidak tersedia (tidak ada di repo maupun di
    folder artefak), graph tidak menyimpan label kelas, jadi provenance ekspor belum dapat diaudit; wajib
    verifikasi ulang bila model di-export ulang sebelum mengubah pin SHA-256 di `fetch_model.py`.
  - Bagian **Superseded diagnostic on `prepared-v2`**: angka 0.9554/0.3291 ditandai tidak sebanding dan
    digantikan hasil yang cocok dengan run.
  - Bagian **Out of scope: independent test**: metrik validasi dipisahkan tegas dari independent test
    (2.310 sampel, macro-F1 `0.9164685904832655`) yang tidak dipakai memilih urutan kelas.
  - Sanity check delta diisi eksplisit (selisih `0.001`, dilaporkan sebagai konsisten, bukan sebagai bukti
    preprocessing identik), dan paragraf Reproducibility menjelaskan run ONNX tanpa torch.
- `docs/foodloop/CHANGELOG.md`: bullet README pada entri Render Free diselaraskan dengan angka baru.

### Catatan
- Tidak ada perubahan kode model, dataset, service, atau konfigurasi deployment. Angka independent test tidak diubah.
- Tidak ada commit/push/deploy. `git diff --check` lulus.

## 2026-12-23 - Food Vision V3: prasyarat deployment Render Free (service ONNX terpisah) (branch `feature/food-vision-dataset`)

### Akar masalah
- `ml/food-vision/requirements.txt` hanya berisi Pillow/PyYAML/numpy/pytest, sehingga service FastAPI
  tidak bisa di-deploy apa adanya (tidak ada `fastapi`, `uvicorn`, `onnxruntime`, `python-multipart`).
- `service/app.py` tidak memeriksa `Authorization` sama sekali, padahal `src/lib/food-vision-client.ts`
  sudah mengirim `Bearer $FOOD_VISION_API_KEY`. Endpoint publik tanpa autentikasi.
- Batas 4 MB hanya membatasi byte, bukan piksel. JPEG 4 MB bisa decode ke ~100 MP; pengukuran RSS nyata
  pada uvicorn: idle 82 MB, 6000x6000 → 362 MB, 9000x9000 → 712 MB (melebihi 512 MB Render Free).
- `service/app.py` tidak membaca `PORT`, sehingga port yang diberikan platform tidak terpakai.
- `src/food_vision/inference.py` memakai `V3_CLASS_ORDER = ("fresh", "semi_fresh", "rotten")` dan
  `resolve_v3_class_order()` hanya memakai urutan checkpoint bila **sama** dengan konstanta itu. Urutan
  yang benar (terbukti empiris) adalah `("fresh", "rotten", "semi_fresh")`, jadi jalur PyTorch menukar
  `rotten` dan `semi_fresh`. Tiga script verifikasi juga mencetak "CRITICAL BUG" untuk kondisi yang benar.

### Diubah
- `ml/food-vision/service/requirements.txt` (baru): `fastapi`, `uvicorn`, `onnxruntime`,
  `python-multipart`, `Pillow`, `numpy`. Sengaja terpisah dari `requirements.txt` agar set audit dataset
  di laptop tidak berubah; `uvicorn[standard]` tidak dipakai untuk menghemat RAM.
- `ml/food-vision/service/app.py`: autentikasi Bearer `FOOD_VISION_API_KEY` (konstan-waktu via
  `hmac.compare_digest`, `401` + `WWW-Authenticate`; nonaktif bila env kosong agar dev lokal tetap jalan),
  `auth_required` di `/health`, batas piksel `max_image_pixels` (default 40 MP) yang dipetakan ke
  `413 image_too_large`, dan `__main__` membaca `PORT` (default 8000).
- `ml/food-vision/src/food_vision/onnx_inference.py`: `MAX_IMAGE_PIXELS = 40_000_000`,
  `ImageDimensionsTooLargeError` (subclass `InvalidImageError`), pemeriksaan dimensi dari header sebelum
  decode di `validate_and_load_rgb_image()`, dan parameter `max_pixels` di `predict_onnx_image()`.
- `ml/food-vision/src/food_vision/inference.py`: `V3_CLASS_ORDER` menjadi `("fresh", "rotten", "semi_fresh")`;
  `resolve_v3_class_order()` kini memprioritaskan `classes`/`class_to_idx` dari checkpoint.
- `ml/food-vision/service/fetch_model.py` (baru): unduh ONNX saat build dari `FOOD_VISION_MODEL_URL`,
  verifikasi SHA-256 `48ade9fd...f0729`, hapus file parsial bila hash tidak cocok. Model tetap tidak masuk Git.
- Script `verify_v3_checkpoint.py`, `test_v3_inference.py`, `verify_v3_complete.py`: peringatan
  "CRITICAL BUG" diganti laporan informasional; `verify_v3_complete.py` tidak lagi mencetak daftar
  "files modified" yang sudah tidak benar.
- `src/food_vision/class_order_verification.py`: docstring/komentar/`_verdict()` disesuaikan dengan hasil
  pengukuran (tidak ada perubahan logika pemilihan kandidat).
- Test: `tests/test_service.py` (+6: Bearer wajib/terbuka, pixel budget, predictor default, PORT),
  `tests/test_onnx_inference.py` (+3: pixel budget objek/encoded, batas default),
  `tests/test_inference.py` (urutan kelas dibalik + test prioritas metadata checkpoint),
  `tests/test_fetch_model.py` (baru, 6 test).
- `ml/food-vision/README.md`: hasil pengukuran Phase 5C diselaraskan dengan run beku
  (accuracy 0.907312, macro-F1 0.905318, 1.942 gambar validasi, urutan `fresh, rotten, semi_fresh`,
  kesesuaian prediksi ONNX vs CSV run 1.0000), sumber angka didokumentasikan, keterbatasan provenance
  ekspor ONNX dicatat, dan bagian deployment Render Free (root dir, build/start command, env,
  distribusi model, batas yang diketahui).

### Catatan
- Tidak ada commit/push/deploy dan tidak ada perubahan environment variable.
- Tidak diubah: AI Photo Analysis (`src/lib/ariaseta.ts`, `/api/food-image/analyze`), AI Assistant,
  RAG, provider global, Inventory, Waste Insights, `src/lib/food-vision-client.ts`.
- Sisa risiko: timeout klien 10 s vs cold start Render ~60 s; `DEFAULT_DATASET_VERSION` masih
  `prepared-v2` (label kosmetik).

## 2026-12-23 - Persiapan Preview Vercel: dokumentasi env RAG native + rencana uji (branch `feature/food-vision-dataset`)

### Akar masalah (dokumentasi, bukan kode)
- `.env.local.example` dan tabel env di `AI-INTEGRATION.md` masih menggambarkan RAG lewat **Flowise**
  (`FLOWISE_API_URL`, `FLOWISE_CHATFLOW_ID`, `FLOWISE_API_KEY`) dan menyebut `GEMINI_API_KEY` "tidak dipakai".
  Padahal `POST /api/knowledge/ask` sudah memakai RAG native (`src/lib/rag-client.ts`): Gemini embedding →
  Qdrant → Ariaseta, dan **membutuhkan** `GEMINI_API_KEY`, `QDRANT_URL`, `QDRANT_API_KEY`. Tanpa ketiganya
  route membalas `503 not_configured`. Dokumentasi yang salah ini berisiko membuat env Preview tidak lengkap.
- `QDRANT_COLLECTION` tidak dibaca kode mana pun (nama koleksi di-hardcode `fodloop-knowledge`), sehingga
  nilai lama `foodloop-knowledge` di `.env.local` tidak berpengaruh.

### Diubah
- `.env.local.example`: bagian RAG ditulis ulang (Gemini + Qdrant wajib, Flowise dikomentari sebagai arsip);
  komentar `AI_PROVIDER`/`GEMINI_API_KEY` yang menyebut provider `gemini` dihapus karena cabang itu sudah tidak ada.
- `docs/foodloop/AI-INTEGRATION.md`: diagram alur RAG diperbaiki (Gemini embedding → Qdrant → Ariaseta),
  tabel env diperbarui, checklist produksi diperbarui, dan ditambah **§7 Uji Preview Vercel** berisi tabel
  uji terpisah untuk `explain` dan `ask` beserta kriteria lulus.
- Tidak diubah: kode aplikasi, Cek Foto, Food Vision, `src/lib/litellm.ts`, `src/lib/ai-provider.ts`,
  `src/lib/rag-client.ts`, `infra/litellm/config.yaml`.

### Catatan
- Tidak ada commit/push/deploy dan tidak ada perubahan environment variable.
- Blocker Preview: `FOOD_VISION_CLOUD_URL` belum ada (Food Vision tetap `503` di Preview, sesuai desain);
  `LITELLM_BASE_URL` di Vercel harus `https://router.ariaseta.com/v1` (bukan `localhost`).

## 2026-12-23 - AI Assistant: default model `deepseek-v4-flash` (bukan alias `foodloop-primary`) (branch `feature/food-vision-dataset`)

### Akar masalah
- `POST /api/assistant/explain` memakai `DEFAULT_LITELLM_MODEL = "foodloop-primary"` bila `LITELLM_MODEL`
  tidak diisi. `foodloop-primary` hanya alias di konfigurasi proxy LiteLLM; saat `LITELLM_BASE_URL`
  menunjuk Ariaseta langsung, Ariaseta membalas **HTTP 404 `model 'foodloop-primary' not found`**.
  `errorForStatus(404)` memetakannya ke `ai_bad_request`, sehingga route mengembalikan **502**.
  Uji langsung: `deepseek-v4-flash` → HTTP 200 `finish_reason=stop`; `foodloop-primary` → HTTP 404.

### Diubah
- `src/lib/litellm.ts`: `DEFAULT_LITELLM_MODEL` menjadi `deepseek-v4-flash`, dengan komentar mengapa alias
  proxy tidak boleh dipakai sebagai default. `LITELLM_MODEL` dari environment tetap diprioritaskan.
- `tests/ai-provider.test.ts`: test default diperbarui ke `deepseek-v4-flash`; ditambah regression test
  bahwa `LITELLM_MODEL` dari env menang atas default (termasuk nilai kosong/spasi → kembali ke default),
  dan test bahwa default tidak pernah `foodloop-primary`.
- `tests/explain-route.test.ts`: label model pada respons mengikuti model yang diminta; ditambah test bahwa
  body request ke upstream memakai `deepseek-v4-flash` dan bahwa `LITELLM_MODEL` dari env tetap menang.
- `.env.local.example`, `docs/foodloop/AI-INTEGRATION.md`: default `LITELLM_MODEL` didokumentasikan sebagai
  `deepseek-v4-flash` beserta peringatan agar tidak memakai alias `foodloop-primary`.
- Tidak diubah: Cek Foto (`src/lib/ariaseta.ts`, `/api/food-image/analyze`), RAG/Flowise/Qdrant,
  `infra/litellm/config.yaml` (alias proxy tetap ada), Inventory, Waste Insights, Food Vision V3.

### Catatan
- `tests/litellm.test.ts` dan `tests/food-image.test.ts` tetap memakai string `foodloop-primary` hanya sebagai
  nama model sembarang untuk menguji body/header, bukan sebagai default.
- Hasil verifikasi: `npm run typecheck` lulus, `npm run lint` lulus (0 error; 5 warning lama di
  `tests/flowise.test.ts` dan `tests/rag-client.test.ts`), `npm test` **130 passed / 0 failed**,
  `npm run build` lulus, `git diff --check` bersih.
- Belum ada commit/push/deploy dan tidak ada perubahan environment variable.

## 2026-12-23 - Cek Foto memanggil Ariaseta langsung (tanpa LiteLLM) (branch `feature/food-vision-dataset`)

### Akar masalah
- `POST /api/food-image/analyze` masih membaca `LITELLM_BASE_URL` + `LITELLM_API_KEY` dan memakai alias
  `foodloop-primary` lewat `generateStructuredJson()`. Akibatnya Cek Foto bergantung pada proxy LiteLLM,
  padahal keputusan provider adalah Ariaseta langsung dan `ARIASETA_API_KEY` sudah tersedia. Bila proxy
  tidak berjalan, foto gagal dengan `ai_network` meski Ariaseta dapat dijangkau.

### Diubah
- `src/lib/ariaseta.ts` (baru): klien Ariaseta langsung ke `https://router.ariaseta.com/v1/chat/completions`,
  model `deepseek-v4-flash`, `reasoning_effort: "none"`, `response_format: json_schema`, gambar sebagai
  `image_url` data URL, timeout 45 detik, pemetaan status HTTP → kode `ai_*`. Hanya dipakai server.
- `src/app/api/food-image/analyze/route.ts`: memakai `generateAriasetaJson()` dan hanya `ARIASETA_API_KEY`;
  `LITELLM_*` dan `foodloop-primary` tidak lagi dibaca. Validasi foto, batas 4 MB, timeout, validasi hasil,
  dan perlindungan klaim keamanan pangan tidak berubah.
- `src/lib/food-image.ts`: `ImageInput` diimpor dari `@/lib/ariaseta`; pesan `not_configured` menyebut
  `ARIASETA_API_KEY`.
- `.env.local.example`, `docs/foodloop/AI-INTEGRATION.md`: Cek Foto didokumentasikan sebagai Ariaseta langsung;
  `LITELLM_VISION_MODEL` dihapus dari contoh env.
- Tidak diubah: AI Assistant, RAG/Flowise, `src/lib/ai-provider.ts`, `src/lib/litellm.ts`, Inventory,
  Waste Insights, Food Vision V3.

### Test
- `tests/ariaseta.test.ts` (baru): URL & model terverifikasi, body (system/user, `json_schema`,
  `reasoning_effort: "none"`), `image_url` data URL, ekstraksi jawaban, pemetaan status HTTP,
  network/invalid JSON/timeout.
- `tests/food-image.test.ts`: route memanggil Ariaseta dengan model, `Authorization: Bearer`, payload gambar,
  dan JSON Schema; konfigurasi LiteLLM saja → `503 not_configured`; status HTTP, respons invalid, dan
  timeout → 502 dengan kode jelas; API key tidak bocor ke respons/URL/body.

### Catatan
- Hasil verifikasi: `npm run typecheck` lulus, `npm run lint` lulus (0 error; 5 warning lama di
  `tests/flowise.test.ts` dan `tests/rag-client.test.ts`), `npm test` **126 passed / 0 failed**,
  `npm run build` lulus, `git diff --check` bersih.
- Belum ada commit/push/deploy dan tidak ada perubahan environment variable.
- Uji Ariaseta sungguhan di Preview masih perlu: set `ARIASETA_API_KEY` sebagai secret server di Vercel,
  lalu unggah satu foto di `/food-check` dan pastikan respons 200 dengan `model: deepseek-v4-flash`.

### Akar masalah yang terbukti
- **Analisis surplus `502 ai_network`**: `AI_PROVIDER=litellm` dengan `LITELLM_BASE_URL=http://localhost:4000/v1`,
  tetapi tidak ada proses mendengarkan port 4000. Bukan bug kode, melainkan layanan lokal yang tidak berjalan.
- **Kebijakan provider dilanggar**: `infra/litellm/config.yaml` menjadikan Gemini primary dan merangkai tiga
  fallback berbayar (ariaseta → groq → openrouter), bertentangan dengan keputusan Ariaseta-only.
- **Reasoning token menghabiskan anggaran jawaban**: `deepseek-v4-flash` adalah model reasoning. Dengan
  `max_tokens: 2048` dan effort default, `reasoning_tokens` 1.821-3.284 sehingga `finish_reason=length`
  dan JSON terpotong (dipetakan ke `ai_incomplete`). `reasoning_effort: "low"` masih terpotong;
  hanya `"none"` yang menghasilkan `reasoning_tokens=0` dan `finish_reason=stop`.
- **RAG Flowise 500 `Access to this host is denied by policy`**: Flowise 3.1.3 punya deny list SSRF
  (`flowise-components/dist/src/httpSecurity.js`) yang memblokir `localhost`/`127.0.0.0/8`. Node
  "OpenAI Custom Model" memanggil `http://localhost:4000/v1`, jadi setiap prediksi ditolak meski proxy hidup.

### Diubah
- `infra/litellm/config.yaml`: Ariaseta-only (`foodloop-primary` dan `foodloop-ariaseta` →
  `openai/deepseek-v4-flash` @ `https://router.ariaseta.com/v1`), `allowed_openai_params: ["reasoning_effort"]`,
  `groq`/`openrouter`/`router_settings.fallbacks` dihapus.
- `src/lib/litellm.ts`: `buildChatBody()` mengirim `reasoning_effort: "none"`.
- `src/lib/ai-provider.ts`: hanya provider `litellm`; default berubah dari `gemini` ke `litellm`; nilai lain
  ditolak dengan `not_configured` (bukan dialihkan diam-diam).
- `src/lib/gemini.ts`, `tests/gemini.test.ts`: dihapus (tidak ada lagi jalur chat non-Ariaseta).
- `src/lib/surplus-explainer.ts`, `src/components/assistant/assistant-workspace.tsx`: komentar usang diperbarui.

### Test yang benar-benar dijalankan
- `npx tsc --noEmit`: lulus.
- `npm test`: **75 passed, 0 failed** (sebelumnya 67; `gemini.test.ts` 7 kasus dihapus, 15 kasus baru ditambahkan).
- `npm run lint`: lulus. `npm run build`: lulus.
- Kasus regresi baru: `reasoning_effort` ada di body; `reasoning_effort` juga saat ada gambar;
  `finish_reason=length` → 502 `ai_incomplete` tanpa JSON parsial; provider tak terjangkau → 502 `ai_network`
  dengan pesan aman; `GEMINI_API_KEY` sendirian tidak lagi mengonfigurasi provider; `AI_PROVIDER` kosong
  memakai litellm; gemini/openai/groq/openrouter ditolak; alias fallback tetap dilaporkan sebagai cadangan.

### Verifikasi manual (lokal, bukan production)
- Proxy LiteLLM dari venv `fastapi==0.115.14` di port 4000; `POST /v1/chat/completions` (`foodloop-primary`,
  `reasoning_effort: "none"`) → 200, `finish_reason: stop`, header `x-litellm-model-group: foodloop-primary`.
- `POST http://127.0.0.1:3000/api/assistant/explain` dengan 3 item Inventory → **200 dalam 9,3 detik**,
  `model: foodloop-primary`, ringkasan dan saran memakai angka yang benar (4 porsi, 2 liter, 3 ikat).
- `POST /api/knowledge/ask` dengan Inventory + pertanyaan prioritas → **200 dalam 14,6 detik**, 4 sumber
  dokumen (`FoodLoop AI Knowledge Base v1.0` hlm. 2/3/4), jawaban memisahkan fakta aplikasi, isi dokumen,
  dan rekomendasi, serta menyatakan dokumen belum membahas urutan prioritas.
- `POST /api/knowledge/ask` **tanpa** Inventory → 200, `appData: null`, dan AI menyatakan data Inventory
  tidak disertakan (tidak mengarang total/angka).

### Catatan
- Script peluncur lokal (di luar repo, tidak di-commit): `C:\Users\ASUS\FoodLoop-data\start-litellm.ps1`
  dan `start-flowise.ps1`. `HTTP_SECURITY_CHECK=false` di launcher Flowise **hanya untuk lokal**;
  mematikan proteksi SSRF karena Flowise memanggil `localhost`. Jangan dipakai di Railway/production.
- Embedder Flowise masih `gemini-embedding-001` (node embedding untuk retrieval, bukan provider chat).
  Perlu keputusan pengguna apakah ini termasuk larangan "provider lain".
- Tidak ada commit, push, merge, atau deploy. File untracked (`.agents/`, `.claude/`, `skills-lock.json`,
  `ml/food-vision/*`) dipertahankan.
- Blocker tersisa: `LITELLM_MASTER_KEY` belum ada di `.env.local`; launcher memakai `LITELLM_API_KEY`
  sebagai master key. Perlu ditambahkan manual bila ingin nilai berbeda.
- **Computer Vision V3 tidak diklaim siap integrasi.** Class mapping V3 masih `BLOCKED`
  (menunggu eksekusi verifier di Colab dengan prepared-v3 asli).

## 2026-12-20 - Phase 5C: notebook Colab untuk verifikasi class order V3 (branch `feature/food-vision-dataset`)

### Ditambahkan
- `ml/food-vision/notebooks/verify_v3_class_order_colab.ipynb` (18 cell): mount Google Drive,
  pre-check jumlah baris `train.csv`/`val.csv` terhadap `train_images: 9817` /
  `validation_images: 1942` milik checkpoint **sebelum** inference, ekstraksi bundle verifier
  dengan pin SHA-256 per file, preflight `torch.load(..., weights_only=True)`, dry run, satu
  forward pass, lalu verifikasi ulang SHA-256 checkpoint setelah run.
- Bundle `foodloop-verifier.zip` (6 file, 21.805 byte) berisi hanya modul yang dibutuhkan
  verifier: `__init__.py`, `training_spec.py`, `training.py`, `inference.py`,
  `class_order_verification.py`, `verify_v3_class_order.py`. Dibuat karena verifier belum ada di
  `origin/main` (`origin/main` = `b7efd5f`, tidak memuat `ml/food-vision/src/food_vision`).
- README `ml/food-vision`: subbagian "Running it in Google Colab" + baris notebook di tabel file.

### Hasil verifikasi (dijalankan di laptop, tanpa torch)
- `python -m pytest tests/ -q`: 67 passed.
- Semua 8 code cell notebook lolos `compile()` (0 syntax error), notebook valid `nbformat 4`.
- Gate identitas direplikasi lokal dengan `prepared-v2`: `{'train': 9846, 'val': 2113}` ->
  `mismatch: ['train', 'val']`, run dihentikan sesuai desain.
- Ekstraksi `foodloop-verifier.zip` ke direktori kosong: 6/6 file cocok dengan pin SHA-256, dan
  `verify_v3_class_order.py --dry-run` berjalan dari hasil ekstraksi (exit 0, 2.113 baris,
  0 gambar hilang) - membuktikan bundle cukup tanpa clone repo.
- Resolusi `relative_path` contoh (`Fresh Banana(1-4)/Banana (5).jpeg`) terhadap image root: OK.

### Catatan
- Checkpoint asli tidak diubah; notebook hanya membaca dan membandingkan SHA-256 sebelum/sesudah.
- Tidak ada training, commit, push, deploy, atau perubahan integrasi Food Check.
- Status: **siap dieksekusi di Colab**, skor kedua kandidat masih belum diketahui.
- Blocker tersisa: `AgriFreshNET-prepared-v3` (9817/1942) dan artefak epoch 5 hanya ada di
  Google Drive; jalur Drive di cell 2 notebook harus disesuaikan dengan layout Drive sebenarnya.

## 2026-12-20 - Phase 5C: status training V3 & gate dataset prepared-v3 (branch `feature/food-vision-dataset`)

### Temuan
- Checkpoint yang ada tetap `v3-frozen-epoch3/best_checkpoint.pt`, `epoch: 3`, SHA-256
  `12a4973d440816d58153f71abf492cb6bdba1feed2f90026b8eabb299434226c`, `classes =
  ['fresh','rotten','semi_fresh']`, `best_validation_macro_f1 = 0.9063059457380639`.
- `config` di dalam checkpoint menyatakan training target 5 epoch, `dataset: 'AgriFreshNET
  prepared-v3'`, `train_images: 9817`, `validation_images: 1942`, `seed: 42`, `started_utc:
  2026-12-19T05:29:51Z`. Jadi checkpoint ini adalah epoch 3 dari rencana 5 epoch.
- **Tidak ada** bukti epoch 4/5, `last.pt`, `history.json`, `model-metadata.json`, atau log
  training di laptop ini. `AgriFreshNET-prepared-v3` juga tidak ada di disk; yang ada hanya
  `prepared-v1` (9844/2113/2112) dan `prepared-v2` (9846/2113/2110), keduanya tidak cocok
  dengan 9817/1942.
- Google Drive tidak ter-mount di mesin ini (tidak ada drive letter Drive/rclone), sehingga
  keberadaan artefak di Drive tidak dapat diverifikasi dari sini.

### Ditambahkan
- `class_order_verification.check_dataset_identity()`: membandingkan ukuran split yang dimuat
  dengan `train_images`/`validation_images` milik checkpoint, lalu melaporkan `mismatches`.
- `verify_v3_class_order.py`: gate identitas dataset berbasis pembacaan metadata checkpoint
  tanpa torch (`read_checkpoint_metadata`, unpickler yang menolak semua kelas non-builtin).
  Skrip **menolak menskor (exit 3)** bila split tidak cocok, dengan opsi
  `--allow-dataset-mismatch` hanya untuk diagnostik. Gate dijalankan sebelum forward pass.
- Laporan Markdown kini memuat bagian `## Dataset identity` dengan peringatan eksplisit.

### Hasil verifikasi
- `python -m pytest tests/ -q` di `ml/food-vision`: 67 passed (37 lama + 30 baru).
- `verify_v3_class_order.py --dry-run`: 2.113 baris `val.csv`, 0 gambar hilang, tanpa torch.
- `verify_v3_class_order.py` tanpa argumen: gate menolak dengan
  `train: checkpoint trained on 9817, loaded split has 9846` dan
  `val: checkpoint trained on 1942, loaded split has 2113`, exit 3. Sebelum gate ditambahkan,
  skrip hanya berhenti karena torch tidak terpasang.
- Skor kedua kandidat pemetaan **masih belum diketahui**.

### Catatan
- Checkpoint asli tidak diubah dan tidak disalin.
- Status pekerjaan: **BLOCKED** pada `AgriFreshNET-prepared-v3` dan artefak epoch 5.
- Langkah berikutnya: pindahkan `AgriFreshNET-prepared-v3`, `best_checkpoint.pt` final, dan
  log/history dari Drive ke `C:\Users\ASUS\FoodLoop-data`, lalu jalankan ulang verifikasi.

## 2026-12-13 - Phase 5C: prosedur verifikasi empiris class order Food Vision V3 (branch `feature/food-vision-dataset`)

### Konteks
Checkpoint `v3-frozen-epoch3/best_checkpoint.pt` menyimpan
`classes = ['fresh', 'rotten', 'semi_fresh']`, sedangkan `training_spec.CANONICAL_LABELS` dan
`inference.V3_CLASS_ORDER` adalah `('fresh', 'semi_fresh', 'rotten')`. Tidak ada kode di repo
yang menulis field `classes` tersebut, jadi urutan aslinya belum terbukti. Jika urutan checkpoint
yang benar, prediksi `semi_fresh` dan `rotten` saat ini tertukar. Karena itu urutan kelas tidak
diasumsikan, melainkan diuji secara empiris pada split validasi.

### Ditambahkan (alat verifikasi, belum dijalankan dengan model nyata)
- `ml/food-vision/src/food_vision/class_order_verification.py`: inti perbandingan tanpa PyTorch.
  Satu forward pass menghasilkan top-1 index, lalu kedua kandidat pemetaan dinilai dari index
  yang sama sehingga selisih skor hanya berasal dari pemetaan label. Menyediakan
  `validate_class_order`, `CandidateOrder`, `candidate_orders`, `top1_indices`,
  `predict_labels`, `score_candidate`, `select_winner`, `compare_candidates`, `render_markdown`.
- `ml/food-vision/scripts/verify_v3_class_order.py`: CLI yang memuat checkpoint **read-only**,
  memuat `val.csv` (atau `test.csv` dengan `--split test`), menjalankan satu forward pass
  deterministik (`model.eval()`, `torch.no_grad()`, transform eval tanpa augmentasi, tanpa
  shuffle), lalu menulis laporan Markdown + JSON. `--dry-run` memvalidasi path dan CSV tanpa
  torch. Jika torch tidak ada, skrip berhenti dengan pesan jelas dan tidak memasang apa pun.
- `ml/food-vision/tests/test_class_order_verification.py`: 26 tes tanpa PyTorch (permutasi,
  dedup kandidat, argmax dan tie, kedua pemetaan, confusion matrix, tie verdict, render laporan).

### Hasil verifikasi
- `python -m pytest tests/ -q` di `ml/food-vision`: 63 passed (37 lama + 26 baru).
- `python scripts/verify_v3_class_order.py --dry-run`: 2.113 baris `val.csv` terbaca,
  semua 2.113 file gambar ditemukan, tidak ada yang diskor.
- `python scripts/verify_v3_class_order.py`: berhenti terkontrol karena `torch` tidak terpasang
  di laptop. Skor kedua pemetaan **belum diketahui** dan belum diklaim.

### Catatan
- Checkpoint asli tidak diubah; laporan ditulis ke direktori terpisah dan skrip menolak menulis
  di atas file checkpoint.
- `scripts/audit_dataset.py` sengaja belum diperbaiki (di luar blocker integrasi).
- `inference.py` dan `tests/test_inference.py` belum diubah; keduanya menunggu hasil verifikasi.
- Direktori `ml/food-vision/reports/` belum ada dan belum masuk `.gitignore`; laporan hasil
  torch akan muncul sebagai file untracked sampai diputuskan.

## 2026-12-13 - Phase 5B: fondasi baseline Food Vision (branch `feature/food-vision-dataset`)

### Ditambahkan (modul training, belum ada training yang dijalankan)
- `ml/food-vision/src/food_vision/training_spec.py`: bagian tanpa PyTorch - pemuatan split
  `train.csv`/`val.csv` saja (`test.csv` ditolak oleh loader training), pemetaan kelas
  `fresh/semi_fresh/rotten`, pengecekan izolasi train/val, cek keberadaan file gambar,
  metrik (accuracy, macro precision/recall/F1, F1 per kelas, confusion matrix), dan
  metadata versioning model.
- `ml/food-vision/src/food_vision/training.py`: MobileNetV3-Small transfer learning dengan
  bobot ImageNet, augmentasi hanya untuk train, validasi deterministik, dataset lazy
  (satu gambar per `__getitem__`), DataLoader dengan worker terbatas, checkpoint
  `best.pt`/`last.pt` + resume, `history.json`, `config.json`, dan `model-metadata.json`.
  PyTorch diimpor di dalam fungsi supaya modul tetap bisa diimpor di laptop tanpa torch.
- `ml/food-vision/configs/training.yaml`: preset `smoke` (48 gambar/kelas, 1 epoch) dan `baseline`.
- `ml/food-vision/notebooks/train_baseline_mobilenetv3.ipynb`: notebook Google Colab yang
  memasang dan memverifikasi torch/torchvision sendiri, memvalidasi split, menjalankan smoke,
  lalu baseline hanya jika `APPROVED_TO_TRAIN = True`; evaluasi test di balik `EVALUATE_TEST`.
- `ml/food-vision/tests/test_training_spec.py`: 15 tes (split, pemetaan kelas, metrik, metadata,
  struktur notebook, impor tanpa torch).

### Hasil verifikasi
- `python -m pytest tests/ -q` di `ml/food-vision`: 33 passed (18 tes lama + 15 tes baru).
- Split nyata v2: train 9.846 (3267/3279/3300), val 2.113 (700/703/710), overlap path 0,
  overlap source group 0, 40 sampel path gambar ditemukan semua.
- PyTorch tidak dipasang di laptop. Model belum dilatih, jadi belum ada checkpoint nyata.

## 2026-12-12 — Phase 5: RAG terverifikasi, Cek Foto, regresi (branch `feature/phase-4-provider-abstraction`, belum di-commit)

### Flowise / Qdrant (konfigurasi chatflow, backup di luar repo)
- Node Qdrant: dimensi 3972 → 3072 (sesuai koleksi `fodloop-knowledge` dan output `gemini-embedding-001` yang diukur).
- Prompt respons kini memuat `{context}`. Sebelumnya tidak ada, sehingga potongan dokumen tidak pernah sampai ke model.
- Return Source Documents diaktifkan; metadata loader PDF diperbaiki (JSON valid + `source_title`).
- Upsert: point 0 → 18. Retrieval diuji live: pertanyaan dokumen dijawab dari bagian 4; pertanyaan di luar dokumen diberi label "belum dibahas dokumen".

### Aplikasi
- `src/lib/knowledge-coverage.ts`: badge "Berdasarkan dokumen FoodLoop" / "Dokumen tidak memuat jawaban" / "Tanpa dokumen FoodLoop". Retriever selalu mengembalikan topK potongan, jadi jumlah sumber saja tidak cukup.
- Judul sumber memakai `source_title`; placeholder loader `"blob"` diabaikan.
- Cek Foto: urutan hasil (terlihat → kemungkinan masalah → tidak dapat dipastikan → pertanyaan → langkah), pertanyaan tetap tentang lama simpan/suhu/penanganan, dan peringatan pemeriksaan langsung (aturan di kode).

### Verifikasi
- typecheck, lint, test 79/79, build, `git diff --check`: lulus.
- Browser E2E live (Flowise + Qdrant + LiteLLM): 40/40 lulus.

### Catatan
- `main` di GitHub (b7efd5f) tidak memuat file baru yang belum di-track (mis. `ai-provider.ts`, `flowise.ts`, `assistant-workspace.tsx`) padahal file yang di-commit mengimpornya.

## 2026-12-10 — Redesign UI premium orange (branch `feature/premium-orange-ui`)

### Diubah
- Sistem visual global: kanvas warm cream, permukaan putih, teks charcoal, burnt orange sebagai aksen, garis dan radius konsisten, fokus keyboard terlihat, serta layout light-only.
- Sidebar diganti top navigation responsif yang mempertahankan tautan dan penanda halaman aktif.
- Dashboard menjadi ringkasan dinamis dari LocalStorage: total item, item segera habis, item lewat tanggal, item tanpa tanggal, komposisi kategori, dan akses cepat. Semua angka berasal dari `computeInsights`, bukan AI.
- Inventory mendapat tampilan form/kartu baru dan pencarian nama; CRUD, filter kategori, validasi, konfirmasi hapus, dan LocalStorage dipertahankan.
- Waste Insights dan AI Assistant mendapat tata letak baru; kontrak API, alur Gemini, fakta deterministik, dan disclaimer dipertahankan.
- Empty state dan page heading diseragamkan.

### Batas verifikasi
- Belum menjalankan typecheck/lint/test/build atau browser QA pada branch ini. Harus diuji di lingkungan project sebelum merge.
- Perubahan visual tidak mengubah rumus `computeInsights` atau endpoint AI.

# Changelog

Hanya berisi perubahan yang benar-benar terjadi. Format: tanggal, perubahan, alasan.

## 2026-12-12 — AI Workspace + integrasi Flowise lanjutan (belum di-commit)

### Ditambahkan
- AI Workspace (`/assistant`): satu percakapan untuk pertanyaan dokumen (Flowise) dan "Analisis surplus saya"
  (API explain yang sudah ada). Sambutan + saran pertanyaan, Enter kirim / Shift+Enter baris baru,
  percakapan baru, riwayat di sessionStorage, panel "Data Anda saat ini" (dihitung aplikasi), tautan Cek Foto.
- Renderer Markdown aman (`src/lib/markdown.ts`, `components/assistant/markdown.tsx`), tanpa dependency dan tanpa HTML mentah.
- Sesi Flowise lewat `chatId` (kontrak diverifikasi dari Flowise 3.1.3 terpasang).
- Konteks Inventory opsional untuk pertanyaan dokumen: dihitung server dan ditandai sebagai fakta terverifikasi.
- Sumber dokumen dapat dibuka-tutup; tanpa sumber → "Tidak ditemukan dokumen FoodLoop yang relevan".
- `.env.local.example` (+ pengecualian `.gitignore`), `docs/foodloop/AI-INTEGRATION.md`.

### Diubah
- `KnowledgeAssistant` dan panel `SurplusExplainer` di halaman Assistant digantikan AI Workspace;
  `DataUsed` dari `surplus-explainer.tsx` dipakai ulang. Kontrak API tidak berubah selain field tambahan
  `chatId` dan `appData` pada `/api/knowledge/ask`.
- Aturan untuk Flowise: "batas tersedia" bukan tanggal kedaluwarsa resmi; jangan menyimpulkan aman/berbahaya dari tanggal.

## 2026-12-12 — Phase 5: integrasi, Reports, Cek Foto, QA (belum di-commit)

### Ditambahkan
- Knowledge (RAG) Assistant: `src/lib/flowise.ts`, `POST /api/knowledge/ask`, UI di halaman AI Assistant.
  Jawaban tanpa `sourceDocuments` dilabeli "tanpa sumber dokumen".
- Reports: `src/lib/report.ts` (aturan tetap, tanpa AI), halaman `/reports`.
- Cek Foto Makanan: `src/lib/food-image.ts`, `POST /api/food-image/analyze` (LiteLLM, model vision terverifikasi),
  halaman `/food-check`. Validasi isi file, batas 4 MB, penolakan klaim keamanan yang tak terbukti, peringatan statis.
- `quantityByUnit` di Waste Insights; field `risks` di explainer; "Data yang dipakai" ditampilkan.
- Test: inventory, insights, report, flowise, food-image (total 65).
- `docs/foodloop/PHASE-5-AUDIT.md`, `docs/foodloop/PHASE-5-TEST-REPORT.md`.

### Diperbaiki
- Id ganda pada form Inventory saat form tambah dan edit tampil bersamaan.
- Teks UI yang menyebut "Gemini" padahal provider dapat berupa LiteLLM.

## 2026-12-12 — Phase 4: provider layer + LiteLLM (branch `feature/phase-4-provider-abstraction`)

### Ditambahkan
- `src/lib/ai-provider.ts`: antarmuka `AIProvider` dan pemilihan provider dari env server
  (`AI_PROVIDER` = `gemini` (bawaan) | `litellm`). Provider tidak dikenal atau kredensial kurang = `not_configured`, tanpa fallback diam-diam.
- `src/lib/litellm.ts`: klien LiteLLM (`/chat/completions`, `json_schema`, timeout 30 dtk). Model yang menjawab
  dibaca dari header `x-litellm-model-group` / `x-litellm-attempted-fallbacks`; jawaban cadangan diberi label cadangan.
- Test: `tests/litellm.test.ts`, `tests/ai-provider.test.ts`, 3 kasus LiteLLM di `tests/explain-route.test.ts`.

### Diubah
- Route explainer memakai `getAIProvider()`; field `model` = model yang benar-benar menjawab.
- Pesan error dibuat netral provider ("layanan AI", bukan "Gemini").

### Hasil verifikasi (lokal)
- typecheck, lint, 36 test, build lulus.
- LiteLLM per alias dengan `disable_fallbacks`: `foodloop-primary` dilayani endpoint Gemini `gemini-3.5-flash-lite`
  (fallback 0); `foodloop-ariaseta` OK; `foodloop-groq` 404 (model id tanpa prefix `openai/`);
  `foodloop-openrouter` 400 (`nvidia/nemotron3.5-super-vl` bukan model id valid).
- Route `/api/assistant/explain` via LiteLLM: 2/2 HTTP 200, dilayani `foodloop-primary`.
- Belum terverifikasi langsung: label fallback (mock fallback dinonaktifkan di proxy); Flowise Chatflow (kredensial kosong).

## 2026-12-10 — Phase 3: audit dan perbaikan (branch `feature/gemini-surplus-explainer`, belum di-commit)

### Diperbaiki
- **Test tidak ada di repo** (tidak dapat diulang). Ditambahkan `tests/` dan script `npm test`
  memakai `node:test` bawaan Node 24 + loader kecil `tests/support/` untuk alias `@/` dan file `.ts`.
  Tanpa dependency baru. 22 test: validasi input, fakta, struktur output, angka karangan,
  klien Gemini (status HTTP, jaringan, timeout, respons non-JSON), dan route
  (inventory kosong/input tidak valid/tanpa API key → Gemini tidak dipanggil).
- **Format API Gemini bercampur dengan logika bisnis.** `buildInteractionBody` dan
  `extractInteractionText` dipindah dari `surplus-explainer.ts` ke `gemini.ts`. Logika bisnis kini
  hanya membuat `StructuredJsonRequest` netral (`buildExplainerRequest`); `gemini.ts` menyediakan
  `generateStructuredJson`. Alasan: Phase 4 dapat menambah provider tanpa mengubah logika bisnis.
- **Body permintaan dibaca penuh sebelum dicek ukurannya.** Route kini menolak `content-length`
  > 100 KB sebelum membaca body.
- **Kegagalan Gemini tidak tercatat di server.** Ditambahkan `console.warn` berisi status HTTP dan
  kode error Google saja (tanpa API key, tanpa isi inventory) agar QA API asli dapat didiagnosis.

### Hasil verifikasi
- `npm run typecheck`, `npm run lint`, `npm test` (22/22), `npm run build`, `git diff --check` lulus.
- Kode Gemini tidak ada di bundle client; file Inventory dan Waste Insights tidak berubah.
- Belum diuji dengan API key asli maupun di browser.

## 2026-12-09 — Phase 3: Gemini Surplus Explainer (branch `main`, belum di-commit)

### Ditambahkan
- `src/lib/surplus-explainer.ts` (murni): validasi body permintaan (maks 200 item, item tidak
  valid → ditolak, inventory kosong → `empty_inventory`), fakta deterministik dari
  `computeInsights`, skema output `summary`/`observations`/`suggestions`/`limitations`,
  ekstraksi teks dari respons Interactions API, validasi output, dan pesan error berbahasa Indonesia.
  Jawaban AI yang memuat angka di luar fakta input ditolak (`ai_ungrounded`).
- `src/lib/gemini.ts`: klien `fetch` ke `POST https://generativelanguage.googleapis.com/v1beta/interactions`
  (model `gemini-3.5-flash-lite`, header `x-goog-api-key`, timeout 20 detik, `store: false`),
  pemetaan status HTTP 400/401/403/404/429/5xx, error jaringan, dan timeout. Tanpa SDK/dependency baru.
- `src/app/api/assistant/explain/route.ts`: endpoint server; Gemini tidak dipanggil bila input
  tidak valid, inventory kosong, atau `GEMINI_API_KEY` belum diatur.
- `src/components/assistant/surplus-explainer.tsx`: UI dengan state memuat, kosong, meminta,
  error, dan hasil yang ditandai "Dihasilkan AI".

### Diubah
- `src/app/assistant/page.tsx`: placeholder diganti `SurplusExplainer`. Inventory dan Waste Insights tidak diubah.

### Sumber yang diverifikasi (2026-12-09)
- aistudio.google.com: create-interaction, interactions-overview, structured-output, models,
  api-errors, interactions-breaking-changes-may-2026. Interactions API GA dan direkomendasikan
  untuk project baru; header `Api-Revision` tidak diperlukan; teks ada di
  `steps[].content[].text` dengan `type: "model_output"`.
- Belum terkonfirmasi: bentuk respons saat diblokir safety. Penanganan: status selain
  `completed` atau tanpa teks dianggap gagal (`ai_failed`).

### Hasil verifikasi
- 13 test `node:test` (di luar repo) lulus: validasi input, struktur output, angka karangan,
  ekstraksi respons, pemetaan error HTTP/jaringan/timeout.
- `npm run typecheck`, `npm run lint`, `npm run build`, `git diff --check` lulus; kode Gemini
  tidak ada di bundle client (`.next/static`).
- Belum diuji dengan API key asli maupun di browser.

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
