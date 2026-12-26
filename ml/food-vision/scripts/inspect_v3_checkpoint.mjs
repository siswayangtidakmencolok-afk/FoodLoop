// Read-only V3 checkpoint evidence collector.
// Usage: node scripts/inspect_v3_checkpoint.mjs
// No training, no dependency installation, no checkpoint mutation.

import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const mlRoot = join(scriptDir, "..");
const dataModelRoot = "C:/Users/ASUS/FoodLoop-data/food-vision-models";

async function walk(root, maxDepth = 6, skip = () => false) {
  const out = [];
  async function visit(dir, depth) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < maxDepth && !skip(path)) await visit(path, depth + 1);
      } else {
        try {
          const s = await stat(path);
          out.push({ path, bytes: s.size });
        } catch {
          out.push({ path, bytes: null });
        }
      }
    }
  }
  await visit(root, 0);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function u16(buffer, offset) { return buffer.readUInt16LE(offset); }
function u32(buffer, offset) { return buffer.readUInt32LE(offset); }

function findEocd(buffer) {
  const min = 22;
  for (let i = buffer.length - min; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error("ZIP end-of-central-directory record not found");
}

function zipEntries(buffer) {
  const eocd = findEocd(buffer);
  const count = u16(buffer, eocd + 10);
  const offset = u32(buffer, eocd + 16);
  const entries = [];
  let p = offset;
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) throw new Error(`Invalid central directory header at ${p}`);
    const method = u16(buffer, p + 10);
    const compressedSize = u32(buffer, p + 20);
    const size = u32(buffer, p + 24);
    const nameLength = u16(buffer, p + 28);
    const extraLength = u16(buffer, p + 30);
    const commentLength = u16(buffer, p + 32);
    const localOffset = u32(buffer, p + 42);
    const name = buffer.subarray(p + 46, p + 46 + nameLength).toString("utf8");
    entries.push({ name, method, compressedSize, size, localOffset });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function extractZipEntry(buffer, entry) {
  const p = entry.localOffset;
  if (buffer.readUInt32LE(p) !== 0x04034b50) throw new Error(`Invalid local header for ${entry.name}`);
  const nameLength = u16(buffer, p + 26);
  const extraLength = u16(buffer, p + 28);
  const dataOffset = p + 30 + nameLength + extraLength;
  const raw = buffer.subarray(dataOffset, dataOffset + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`Unsupported ZIP compression method ${entry.method} for ${entry.name}`);
}

// Extract pickle string opcodes and long printable runs without interpreting model tensors.
function pickleStrings(payload) {
  const strings = [];
  for (let i = 0; i < payload.length - 5; i += 1) {
    // BINUNICODE / SHORT_BINUNICODE opcodes used by torch serialization.
    if (payload[i] === 0x58 || payload[i] === 0x8c) {
      const isShort = payload[i] === 0x8c;
      const length = isShort ? payload[i + 1] : u32(payload, i + 1);
      const start = i + 1 + (isShort ? 1 : 4);
      if (length > 0 && length < 4096 && start + length <= payload.length) {
        const candidate = payload.subarray(start, start + length);
        const text = candidate.toString("utf8");
        if (!text.includes("\u0000") && /^[\x20-\x7e\u00a0-\uffff]+$/.test(text)) strings.push(text);
        i = start + length - 1;
      }
    }
  }
  return strings;
}

function relevantStrings(strings) {
  const keep = [
    "epoch", "model_state_dict", "optimizer_state_dict", "config", "history",
    "classes", "class_to_idx", "class_mapping", "labels", "label_names",
    "fresh", "semi_fresh", "rotten", "mobilenet", "architecture", "model_version",
    "dataset_version", "best_validation_macro_f1", "validation", "macro_f1",
    "training_history", "best_checkpoint", "last_checkpoint", "checkpoint", "classifier",
  ];
  const lowerKeep = keep.map((s) => s.toLowerCase());
  return strings.filter((s) => {
    const lower = s.toLowerCase();
    return lowerKeep.some((k) => lower === k || lower.includes(k));
  });
}

async function printJsonFile(path, bytes) {
  if (!/\.json$/i.test(path) || bytes > 256 * 1024) return;
  try {
    const text = await readFile(path, "utf8");
    const parsed = JSON.parse(text);
    console.log(`JSON ${relative(process.cwd(), path)}`);
    console.log(JSON.stringify(parsed, null, 2));
  } catch (error) {
    console.log(`JSON ${path}: parse failed: ${error.message}`);
  }
}

async function main() {
  console.log(`branch: ${(await readFile(join(mlRoot, "../../.git/HEAD"), "utf8")).trim()}`);

  console.log(`\nMODEL FILES UNDER ${dataModelRoot}`);
  const files = await walk(dataModelRoot, 5);
  for (const file of files) console.log(`${file.bytes ?? "?"}\t${file.path}`);

  console.log("\nML MANIFEST/REPORT FILES");
  const mlFiles = await walk(mlRoot, 5, (path) => /(__pycache__|\.pytest_cache|runs|notebooks)$/i.test(path));
  const manifestFiles = mlFiles.filter((file) =>
    /(manifest|freeze|checkpoint|metadata|history|training\.yaml)$/i.test(file.path)
  );
  for (const file of manifestFiles) console.log(`${file.bytes ?? "?"}\t${file.path}`);

  console.log("\nDATA ROOT EVIDENCE FILES (dataset image tree skipped)");
  const dataEvidence = (await walk("C:/Users/ASUS/FoodLoop-data", 5, (path) => /AgriFreshNET(\\|\/)$/i.test(path)))
    .filter((file) => /(manifest|freeze|checkpoint|metadata|history|\.json$|\.ya?ml$|\.csv$)/i.test(file.path));
  for (const file of dataEvidence) console.log(`${file.bytes ?? "?"}\t${file.path}`);

  console.log("\nJSON CONTENT");
  for (const file of [...manifestFiles, ...dataEvidence]) await printJsonFile(file.path, file.bytes ?? 0);

  const checkpoints = files.filter((f) => /\.pt$/i.test(f.path));
  console.log("\nCHECKPOINT EVIDENCE");
  for (const file of checkpoints) {
    const buffer = await readFile(file.path);
    console.log(`${sha256(buffer)}\t${file.path}\t${buffer.length} bytes`);
    const entries = zipEntries(buffer);
    console.log(`  zip entries: ${entries.length}; data.pkl size=${entries.find(e => /\/data\.pkl$/i.test(e.name))?.size ?? "missing"}; tensor/storage entries=${entries.filter(e => /\/data\/\d+$/.test(e.name)).length}`);
    const pickleEntry = entries.find((entry) => /\/data\.pkl$/i.test(entry.name));
    if (!pickleEntry) continue;
    const payload = extractZipEntry(buffer, pickleEntry);
    const strings = pickleStrings(payload);
    console.log(`  pickle strings (${strings.length} total; relevant below):`);
    for (const text of relevantStrings(strings)) console.log(`    ${JSON.stringify(text)}`);
    const metricIndex = strings.indexOf("best_validation_macro_f1");
    const configIndex = strings.indexOf("config");
    const tailStart = Math.max(0, Math.min(metricIndex >= 0 ? metricIndex : strings.length, configIndex >= 0 ? configIndex : strings.length));
    console.log(`  pickle string tail from index ${tailStart} (class-mapping evidence):`);
    for (const text of strings.slice(tailStart, tailStart + 160)) console.log(`    ${JSON.stringify(text)}`);
    const ordered = ["fresh", "semi_fresh", "rotten"].map((label) => strings.indexOf(label));
    console.log(`  first indices fresh=${ordered[0]} semi_fresh=${ordered[1]} rotten=${ordered[2]}`);
    console.log(`  label occurrence counts fresh=${strings.filter(s => s === "fresh").length} semi_fresh=${strings.filter(s => s === "semi_fresh").length} rotten=${strings.filter(s => s === "rotten").length}`);
    for (const key of ["classifier.3.weight", "classifier.3.bias"]) {
      const index = payload.indexOf(Buffer.from(key, "utf8"));
      if (index >= 0) {
        const chunk = payload.subarray(index, Math.min(payload.length, index + 240));
        console.log(`  pickle bytes after ${key}:`);
        console.log(`    hex=${chunk.toString("hex")}`);
        console.log(`    latin1=${JSON.stringify(chunk.toString("latin1"))}`);
      }
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
