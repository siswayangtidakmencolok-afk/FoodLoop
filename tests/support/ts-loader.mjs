// Hook modul Node untuk test: memetakan alias "@/..." ke src/ dan menjalankan .ts sebagai ESM.
// Node 24 sudah bisa menghapus anotasi tipe TypeScript sendiri, jadi tidak perlu dependency.
import path from "node:path";
import { pathToFileURL } from "node:url";

const srcUrl = pathToFileURL(path.resolve("src") + path.sep).href;

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    return nextResolve(new URL(`${specifier.slice(2)}.ts`, srcUrl).href, context);
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.endsWith(".ts")) return nextLoad(url, { ...context, format: "module-typescript" });
  return nextLoad(url, context);
}
