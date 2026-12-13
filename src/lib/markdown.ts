// Parser Markdown kecil untuk jawaban AI (logika murni, tanpa React). Dirender oleh components/assistant/markdown.tsx.
// Didukung: judul (#), paragraf, daftar bertitik/bernomor (dengan indentasi), garis (---),
// **tebal**, *miring* / _miring_, dan `kode`. HTML tidak pernah ditafsirkan.

export type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: { text: string; depth: number }[] }
  | { type: "rule" };

const BULLET = /^(\s*)([*\-•+])\s+(.*)$/;
const NUMBERED = /^(\s*)(\d+)[.)]\s+(.*)$/;

export function parseBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) { flush(); continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flush(); blocks.push({ type: "rule" }); continue; }
    const heading = /^\s*(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { flush(); blocks.push({ type: "heading", level: heading[1].length, text: heading[2] }); continue; }
    const item = BULLET.exec(line) ?? NUMBERED.exec(line);
    if (item) {
      flush();
      const ordered = NUMBERED.test(line) && !BULLET.test(line);
      const depth = Math.min(3, Math.floor(item[1].replace(/\t/g, "    ").length / 2));
      const last = blocks[blocks.length - 1];
      if (last?.type === "list" && (last.ordered === ordered || depth > 0)) last.items.push({ text: item[3], depth });
      else blocks.push({ type: "list", ordered, items: [{ text: item[3], depth }] });
      continue;
    }
    const last = blocks[blocks.length - 1];
    // Baris lanjutan yang menjorok setelah item daftar digabung ke item tersebut.
    if (!paragraph.length && last?.type === "list" && /^\s{2,}/.test(raw)) {
      last.items[last.items.length - 1].text += ` ${line.trim()}`;
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

export type InlineToken = { type: "text" | "strong" | "em" | "code"; text: string };

/** Inline: **tebal**, *miring*, _miring_, `kode`. Penanda yang tidak berpasangan tetap menjadi teks. */
export function tokenizeInline(text: string): InlineToken[] {
  const out: InlineToken[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) out.push({ type: "text", text: text.slice(last, start) });
    if (token.startsWith("**")) out.push({ type: "strong", text: token.slice(2, -2) });
    else if (token.startsWith("`")) out.push({ type: "code", text: token.slice(1, -1) });
    else out.push({ type: "em", text: token.slice(1, -1) });
    last = start + token.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}
