// Deterministic Food Check decision-support module.
// Pure TypeScript: no network calls, no AI/LLM calls, no invented shelf-life constants.
import { isValidDateOnly } from "@/lib/inventory";
import type { FoodVisionPrediction, UncertaintyStatus } from "@/lib/food-vision-client";

export const STORAGE_LOCATIONS = ["room", "fridge", "freezer", "unknown"] as const;
export type StorageLocation = (typeof STORAGE_LOCATIONS)[number];

export type StorageHistory = {
  purchaseDate?: string;
  openedDate?: string;
  storageLocation?: StorageLocation;
  hoursAtRoomTemp?: number;
  handlingNotes?: string;
};

export type StorageHistoryErrors = Partial<Record<keyof StorageHistory, string>>;

export type StorageHistoryValidationResult =
  | { ok: true; value: StorageHistory }
  | { ok: false; errors: StorageHistoryErrors };

export type StorageReferenceRule = {
  referenceId: string;
  foodType: string;
  storageLocation: Exclude<StorageLocation, "unknown">;
  minDays: number;
  maxDays: number;
  guidance: string;
  sourceName: string;
};

export type ShelfLifeEstimate = {
  min_days: number;
  max_days: number;
  reference_id: string;
  source_name: string;
  guidance: string;
  basis: string;
};

export type FoodCheckDecision = {
  cv_available: boolean;
  visual_condition_summary: string;
  prediction_uncertainty: {
    status: UncertaintyStatus | "unavailable";
    raw_confidence: number | null;
    is_calibrated: false;
    note: string;
  };
  food_identity: {
    value: string | null;
    source: "verified_input" | "unknown";
    note: string;
  };
  storage_information: StorageHistory | null;
  storage_risk_flags: string[];
  shelf_life_estimate: ShelfLifeEstimate | null;
  recommended_actions: string[];
  limitations: string[];
  evidence_references: string[];
};

const MAX_ROOM_HOURS = 720;
const MAX_NOTES_LEN = 300;

export function validateStorageHistory(raw: unknown): StorageHistoryValidationResult {
  if (raw === null || raw === undefined) {
    return { ok: true, value: {} };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: { handlingNotes: "Riwayat penyimpanan harus berupa objek." } };
  }

  const input = raw as Record<string, unknown>;
  const errors: StorageHistoryErrors = {};
  const value: StorageHistory = {};

  if (input.purchaseDate !== undefined && input.purchaseDate !== "") {
    if (typeof input.purchaseDate !== "string" || !isValidDateOnly(input.purchaseDate.trim())) {
      errors.purchaseDate = "Tanggal pembelian harus berformat YYYY-MM-DD yang valid.";
    } else {
      value.purchaseDate = input.purchaseDate.trim();
    }
  }

  if (input.openedDate !== undefined && input.openedDate !== "") {
    if (typeof input.openedDate !== "string" || !isValidDateOnly(input.openedDate.trim())) {
      errors.openedDate = "Tanggal dibuka harus berformat YYYY-MM-DD yang valid.";
    } else {
      value.openedDate = input.openedDate.trim();
    }
  }

  if (value.purchaseDate && value.openedDate && value.openedDate < value.purchaseDate) {
    errors.openedDate = "Tanggal dibuka tidak boleh lebih awal dari tanggal pembelian.";
  }

  if (input.storageLocation !== undefined && input.storageLocation !== "") {
    if (
      typeof input.storageLocation !== "string" ||
      !(STORAGE_LOCATIONS as readonly string[]).includes(input.storageLocation)
    ) {
      errors.storageLocation = "Lokasi penyimpanan harus room, fridge, freezer, atau unknown.";
    } else {
      value.storageLocation = input.storageLocation as StorageLocation;
    }
  }

  if (input.hoursAtRoomTemp !== undefined && input.hoursAtRoomTemp !== null && input.hoursAtRoomTemp !== "") {
    if (
      typeof input.hoursAtRoomTemp !== "number" ||
      !Number.isFinite(input.hoursAtRoomTemp) ||
      input.hoursAtRoomTemp < 0 ||
      input.hoursAtRoomTemp > MAX_ROOM_HOURS
    ) {
      errors.hoursAtRoomTemp = `Durasi di suhu ruang harus antara 0 dan ${MAX_ROOM_HOURS} jam.`;
    } else {
      value.hoursAtRoomTemp = input.hoursAtRoomTemp;
    }
  }

  if (input.handlingNotes !== undefined && input.handlingNotes !== null) {
    if (typeof input.handlingNotes !== "string") {
      errors.handlingNotes = "Catatan penanganan harus berupa teks.";
    } else {
      const trimmed = input.handlingNotes.trim().slice(0, MAX_NOTES_LEN);
      if (trimmed) value.handlingNotes = trimmed;
    }
  }

  return Object.keys(errors).length === 0 ? { ok: true, value } : { ok: false, errors };
}

function normalizeFoodKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

export function buildFoodCheckDecision(params: {
  cvPrediction: FoodVisionPrediction | null;
  storageHistory?: StorageHistory | null;
  verifiedFoodIdentity?: string | null;
  storageReferences?: readonly StorageReferenceRule[];
}): FoodCheckDecision {
  const { cvPrediction, storageHistory = null, verifiedFoodIdentity = null, storageReferences = [] } = params;

  const evidenceReferences: string[] = [];
  const limitations: string[] = [
    "Pemeriksaan visual dari foto tidak dapat membuktikan keamanan mikrobiologis atau mendeteksi bakteri/racun yang tidak terlihat.",
  ];
  const recommendedActions: string[] = [];
  const riskFlags: string[] = [];

  // 1. CV prediction handling (never fabricate if null)
  let visualSummary: string;
  let predictionUncertainty: FoodCheckDecision["prediction_uncertainty"];

  if (!cvPrediction) {
    visualSummary = "Model Food Vision tidak tersedia; tidak ada prediksi visual yang dibuat.";
    predictionUncertainty = {
      status: "unavailable",
      raw_confidence: null,
      is_calibrated: false,
      note: "Tidak ada skor model karena inferensi CV tidak tersedia.",
    };
    recommendedActions.push("Periksa kondisi fisik makanan secara langsung (bau, tekstur, lendir, jamur) tanpa mencicipi.");
  } else {
    evidenceReferences.push(`cv:${cvPrediction.model_name}@${cvPrediction.model_version}`);
    const pct = (cvPrediction.raw_confidence * 100).toFixed(1);
    if (cvPrediction.predicted_class === "fresh") {
      visualSummary = `Indikator visual tampak segar (fresh), skor mentah belum dikalibrasi ${pct}%.`;
      recommendedActions.push("Meski tampak segar, tetap periksa bau dan tekstur sebelum mengonsumsi atau menyimpan.");
    } else if (cvPrediction.predicted_class === "semi_fresh") {
      visualSummary = `Indikator visual tampak setengah segar / mulai menua (semi_fresh), skor mentah belum dikalibrasi ${pct}%.`;
      recommendedActions.push("Prioritaskan untuk segera diolah atau digunakan lebih dulu jika pemeriksaan fisik masih layak.");
      recommendedActions.push("Periksa bau dan tekstur secara langsung tanpa mencicipi.");
    } else {
      visualSummary = `Indikator visual tampak busuk / rusak (rotten), skor mentah belum dikalibrasi ${pct}%.`;
      recommendedActions.push("Pisahkan dari bahan makanan lain dan jangan dikonsumsi bila ditemukan jamur, lendir, atau bau menyengat.");
    }

    predictionUncertainty = {
      status: cvPrediction.uncertainty_status,
      raw_confidence: cvPrediction.raw_confidence,
      is_calibrated: false,
      note: "Skor softmax mentah belum dikalibrasi; bukan probabilitas keamanan pangan.",
    };
    limitations.push(
  "Model V3 dilatih untuk klasifikasi visual buah dan sayuran. Hasil pada jenis makanan di luar cakupan pelatihan tidak tervalidasi. Model hanya membedakan 3 kelas visual (fresh, semi_fresh, rotten) dan tidak mengidentifikasi jenis makanan."
);
  }

  // 2. Food identity (never inferred from 3-class freshness labels)
  const cleanIdentity = verifiedFoodIdentity?.trim() || null;
  const foodIdentity: FoodCheckDecision["food_identity"] = cleanIdentity
    ? {
        value: cleanIdentity,
        source: "verified_input",
        note: "Identitas makanan berasal dari input terverifikasi, bukan ditebak dari kelas kesegaran CV.",
      }
    : {
        value: null,
        source: "unknown",
        note: "Identitas makanan tidak diketahui; model V3 tidak memprediksi jenis bahan pangan.",
      };
  if (cleanIdentity) evidenceReferences.push(`food:${normalizeFoodKey(cleanIdentity)}`);

  // 3. Storage history & deterministic risk flags
  const hasStorageData =
    storageHistory !== null &&
    (Boolean(storageHistory.purchaseDate) ||
      Boolean(storageHistory.openedDate) ||
      Boolean(storageHistory.storageLocation) ||
      storageHistory.hoursAtRoomTemp !== undefined ||
      Boolean(storageHistory.handlingNotes));

  if (!hasStorageData) {
    riskFlags.push("riwayat_penyimpanan_kosong");
    limitations.push("Tanggal beli, lokasi/suhu simpan, dan riwayat penanganan tidak diketahui.");
  } else if (storageHistory) {
    evidenceReferences.push("input:storage_history");
    if (!storageHistory.storageLocation || storageHistory.storageLocation === "unknown") {
      riskFlags.push("lokasi_penyimpanan_tidak_diketahui");
    }
    if (storageHistory.hoursAtRoomTemp !== undefined && storageHistory.hoursAtRoomTemp >= 2) {
      riskFlags.push("paparan_suhu_ruang_lama");
    }
    if (storageHistory.openedDate) {
      riskFlags.push("kemasan_sudah_dibuka");
    }
    if (
      storageHistory.storageLocation === "room" &&
      cvPrediction?.predicted_class &&
      cvPrediction.predicted_class !== "fresh"
    ) {
      riskFlags.push("kondisi_menurun_di_suhu_ruang");
    }
  }

  // 4. Shelf-life estimate ONLY when verified food identity + known storage location + reference rule exist
  let shelfLifeEstimate: ShelfLifeEstimate | null = null;
  const loc = storageHistory?.storageLocation;
  if (cleanIdentity && loc && loc !== "unknown") {
    const foodKey = normalizeFoodKey(cleanIdentity);
    const matched = storageReferences.find(
      (r) => normalizeFoodKey(r.foodType) === foodKey && r.storageLocation === loc,
    );
    if (matched) {
      evidenceReferences.push(`ref:${matched.referenceId}`);
      shelfLifeEstimate = {
        min_days: matched.minDays,
        max_days: matched.maxDays,
        reference_id: matched.referenceId,
        source_name: matched.sourceName,
        guidance: matched.guidance,
        basis: `Referensi ${matched.sourceName} untuk ${cleanIdentity} pada penyimpanan ${loc} (panduan kualitas, bukan jaminan keamanan).`,
      };
    } else {
      limitations.push(`Belum ada referensi penyimpanan terverifikasi untuk "${cleanIdentity}" di lokasi "${loc}".`);
    }
  } else {
    limitations.push("Estimasi masa simpan tidak dapat dihitung tanpa identitas makanan dan lokasi penyimpanan yang terverifikasi.");
  }

  recommendedActions.push("Jangan mencicipi makanan untuk menguji keamanannya; bila ragu, jangan dikonsumsi.");

  return {
    cv_available: cvPrediction !== null,
    visual_condition_summary: visualSummary,
    prediction_uncertainty: predictionUncertainty,
    food_identity: foodIdentity,
    storage_information: hasStorageData ? storageHistory : null,
    storage_risk_flags: riskFlags,
    shelf_life_estimate: shelfLifeEstimate,
    recommended_actions: recommendedActions,
    limitations,
    evidence_references: evidenceReferences,
  };
}
