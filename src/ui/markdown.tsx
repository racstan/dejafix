// A tiny, safe Markdown renderer. It builds React elements only (never raw HTML), so anything in an
// entry, even a <script> tag, shows up as plain text. Supports: paragraphs, "-"/"*" and "1." lists,
// fenced code blocks, # headings (shown small), `inline code`, **bold**, and links (shown as text).
import { Fragment, type ReactNode } from "react";

type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "code"; text: string }
  | { kind: "ul" | "ol"; items: string[] };

const UL = /^\s*[-*]\s+(.*)$/;
const OL = /^\s*\d+[.)]\s+(.*)$/;

export function parseBlocks(src: string): Block[] {
  const out: Block[] = [];
  const rows = src.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ kind: "p", text: para.join(" ") });
    para = [];
  };
  while (i < rows.length) {
    const row = rows[i]!;
    if (/^\s*```/.test(row)) {
      flush();
      const body: string[] = [];
      i++;
      while (i < rows.length && !/^\s*```/.test(rows[i]!)) body.push(rows[i++]!);
      i++; // the closing fence (or the end)
      out.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const isUl = UL.test(row);
    if (isUl || OL.test(row)) {
      flush();
      const kind = isUl ? "ul" : "ol";
      const re = isUl ? UL : OL;
      const items: string[] = [];
      while (i < rows.length) {
        const m = re.exec(rows[i]!);
        if (m) items.push(m[1]!);
        else if (/^\s+\S/.test(rows[i]!) && items.length) items[items.length - 1] += ` ${rows[i]!.trim()}`;
        else break;
        i++;
      }
      out.push({ kind, items });
      continue;
    }
    const h = /^#{1,6}\s+(.*)$/.exec(row);
    if (h) {
      flush();
      out.push({ kind: "h", text: h[1]! });
    } else if (row.trim() === "") flush();
    else para.push(row.trim());
    i++;
  }
  flush();
  return out;
}

const INLINE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\([^)\n]*\))/g;

export function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const s = m[0];
    if (m[1]) nodes.push(<code key={k++}>{s.slice(1, -1)}</code>);
    else if (m[2]) nodes.push(<strong key={k++}>{s.slice(2, -2)}</strong>);
    else {
      const parts = /^\[([^\]]+)\]\(([^)]*)\)$/.exec(s)!;
      // text only: a link is never made live
      nodes.push(<Fragment key={k++}>{parts[2] ? `${parts[1]} (${parts[2]})` : parts[1]}</Fragment>);
    }
    last = m.index + s.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function renderMarkdown(src: string): ReactNode[] {
  return parseBlocks(src).map((b, i) => {
    switch (b.kind) {
      case "code": return <pre key={i} className="md-code"><code>{b.text}</code></pre>;
      case "h": return <p key={i} className="md-h">{renderInline(b.text)}</p>;
      case "ul": return <ul key={i}>{b.items.map((t, j) => <li key={j}>{renderInline(t)}</li>)}</ul>;
      case "ol": return <ol key={i}>{b.items.map((t, j) => <li key={j}>{renderInline(t)}</li>)}</ol>;
      default: return <p key={i}>{renderInline(b.text)}</p>;
    }
  });
}

export function Markdown({ text }: { text: string }) {
  return <div className="md">{renderMarkdown(text)}</div>;
}
