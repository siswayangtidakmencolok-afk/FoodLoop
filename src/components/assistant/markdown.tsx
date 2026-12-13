// Renderer Markdown untuk jawaban AI. Menghasilkan elemen React (tanpa dangerouslySetInnerHTML),
// sehingga HTML atau skrip di dalam jawaban model selalu tampil sebagai teks biasa.
import type { ReactNode } from "react";
import { parseBlocks, tokenizeInline } from "@/lib/markdown";

function renderInline(text: string): ReactNode[] {
  return tokenizeInline(text).map((t, i) => {
    if (t.type === "strong") return <strong key={i}>{t.text}</strong>;
    if (t.type === "em") return <em key={i}>{t.text}</em>;
    if (t.type === "code") return <code key={i} className="rounded bg-[var(--surface-muted)] px-1 py-0.5 text-[0.85em]">{t.text}</code>;
    return t.text;
  });
}

const DEPTH_PAD = ["", "ml-5", "ml-10", "ml-14"];

export function Markdown({ text }: { text: string }) {
  const blocks = parseBlocks(text);
  return (
    <div className="space-y-3 text-[0.95rem] leading-7 text-[var(--foreground)]">
      {blocks.map((block, i) => {
        if (block.type === "rule") return <hr key={i} className="border-[var(--line)]" />;
        if (block.type === "heading")
          return block.level <= 2
            ? <h3 key={i} className="pt-1 text-base font-bold">{renderInline(block.text)}</h3>
            : <h4 key={i} className="pt-1 text-[0.95rem] font-bold">{renderInline(block.text)}</h4>;
        if (block.type === "paragraph") return <p key={i}>{renderInline(block.text)}</p>;
        const Tag = block.ordered ? "ol" : "ul";
        return (
          <Tag key={i} className={`space-y-1.5 pl-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
            {block.items.map((item, j) => <li key={j} className={DEPTH_PAD[item.depth]}>{renderInline(item.text)}</li>)}
          </Tag>
        );
      })}
    </div>
  );
}
