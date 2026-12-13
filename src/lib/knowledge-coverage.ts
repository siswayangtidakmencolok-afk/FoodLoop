/**
 * Seberapa jauh jawaban Flowise didukung dokumen FoodLoop.
 *
 * Retriever Qdrant selalu mengembalikan potongan teratas (topK), bahkan untuk pertanyaan yang tidak
 * berhubungan. Jadi "ada sumber" belum berarti "jawaban berasal dari dokumen". Prompt chatflow mewajibkan
 * kalimat tetap "Dokumen FoodLoop yang tersedia belum membahas hal ini." bila potongan tidak memuat jawaban;
 * kalimat itulah yang dideteksi di sini.
 *
 * - "documents": ada potongan dokumen dan model tidak menyatakan dokumen kosong jawaban.
 * - "not_covered": potongan ditemukan, tetapi model menyatakan dokumen tidak membahasnya.
 * - "none": Flowise tidak mengembalikan sumber sama sekali.
 */
export type KnowledgeCoverage = "documents" | "not_covered" | "none";

const NOT_COVERED = /dokumen foodloop yang tersedia (belum|tidak) (membahas|memuat)/i;

export function knowledgeCoverage(answer: string, sourceCount: number): KnowledgeCoverage {
  if (sourceCount === 0) return "none";
  return NOT_COVERED.test(answer) ? "not_covered" : "documents";
}
