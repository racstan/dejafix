// Parses and writes one entry file: a small YAML-subset frontmatter plus `## Cause`, `## Fix`,
// `## Notes` sections. Hand-written so dejafix needs no YAML library. Output is stable: parsing a
// file we wrote and writing it again gives the same text.
import type { Entry, EntryStatus } from "./types.js";

const STATUSES: EntryStatus[] = ["proposed", "approved", "retired"];

/** Lowercase a-z0-9 and dashes, at most 60 characters, never empty. */
export function slugify(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  return s || "entry";
}

// ---- writing ----

// Plain (unquoted) strings are limited to boring characters; everything else is double-quoted.
const PLAIN = /^[A-Za-z0-9_./][A-Za-z0-9_./ ()=+@,<>:-]*$/;
const RESERVED = /^(null|true|false|~|-?\d+(\.\d+)?)$/i;

function quote(s: string): string {
  const body = s
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${body}"`;
}

function str(s: string): string {
  const plainOk = PLAIN.test(s) && !RESERVED.test(s) && !/\s$/.test(s) && !/:( |$)/.test(s) && !/ #/.test(s);
  return plainOk ? s : quote(s);
}

function list(key: string, items: string[]): string[] {
  return items.length === 0 ? [`${key}: []`] : [`${key}:`, ...items.map((i) => `  - ${str(i)}`)];
}

function clean(s: string | undefined): string {
  return (s ?? "").replace(/\r\n?/g, "\n").trim();
}

export function serializeEntry(e: Entry): string {
  const fm: string[] = [
    `id: ${str(e.id)}`,
    `title: ${str(e.title)}`,
    `status: ${e.status}`,
    ...list("symptoms", e.symptoms),
    ...list("tags", e.tags),
    `found_by: ${str(e.found_by)}`,
    `created: ${str(e.created)}`,
    `last_used: ${e.last_used === null ? "null" : str(e.last_used)}`,
    `use_count: ${Math.trunc(e.use_count)}`,
  ];
  const v = e.versions && Object.keys(e.versions).length > 0 ? e.versions : undefined;
  if (v) fm.push("versions:", ...Object.entries(v).map(([k, val]) => `  ${/^[\w.@/-]+$/.test(k) ? k : quote(k)}: ${str(val)}`));
  if (e.merged_into) fm.push(`merged_into: ${str(e.merged_into)}`);
  const body = [`## Cause\n\n${clean(e.cause)}`, `## Fix\n\n${clean(e.fix)}`];
  if (clean(e.notes)) body.push(`## Notes\n\n${clean(e.notes)}`);
  return `---\n${fm.join("\n")}\n---\n\n${body.join("\n\n")}\n`;
}

// ---- reading ----

type Scalar = { value: string; quoted: boolean };

function parseScalar(raw: string): Scalar {
  const t = raw.trim();
  if (t.startsWith('"')) {
    let out = "";
    for (let i = 1; i < t.length; i++) {
      const c = t[i]!;
      if (c === "\\") {
        const n = t[++i];
        out += n === "n" ? "\n" : n === "r" ? "\r" : n === "t" ? "\t" : (n ?? "");
      } else if (c === '"') return { value: out, quoted: true };
      else out += c;
    }
    throw new Error(`Unterminated quoted string: ${raw}`);
  }
  if (t.startsWith("'")) {
    let out = "";
    for (let i = 1; i < t.length; i++) {
      const c = t[i]!;
      if (c === "'") {
        if (t[i + 1] === "'") {
          out += "'";
          i++;
        } else return { value: out, quoted: true };
      } else out += c;
    }
    throw new Error(`Unterminated quoted string: ${raw}`);
  }
  return { value: t.replace(/\s+#.*$/, "").trim(), quoted: false };
}

function splitSections(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let cur: string | undefined;
  let fence = false;
  const buf: string[] = [];
  const flush = () => {
    if (cur) out[cur] = buf.join("\n").trim();
    buf.length = 0;
  };
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = !fence && /^##\s+(Cause|Fix|Notes)\s*$/i.exec(line);
    if (h) {
      flush();
      cur = h[1]!.toLowerCase();
    } else if (cur) buf.push(line);
  }
  flush();
  return out;
}

export function parseEntry(text: string): Entry {
  const src = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = /^\s*---\n([\s\S]*?)\n---[ \t]*(?:\n([\s\S]*))?$/.exec(src);
  if (!m) throw new Error("Entry has no frontmatter (expected --- lines at the top)");
  const scalars: Record<string, Scalar> = {};
  const lists: Record<string, string[]> = {};
  const maps: Record<string, Record<string, string>> = {};
  let key: string | undefined;
  for (const line of m[1]!.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (/^\s/.test(line) && key) {
      const item = /^\s+-\s?(.*)$/.exec(line);
      if (item) {
        (lists[key] ??= []).push(parseScalar(item[1]!).value);
        continue;
      }
      const kv = /^\s+("(?:[^"\\]|\\.)*"|[^:]+?):\s*(.*)$/.exec(line);
      if (kv) {
        (maps[key] ??= {})[parseScalar(kv[1]!).value] = parseScalar(kv[2]!).value;
        continue;
      }
      throw new Error(`Cannot read frontmatter line: ${line}`);
    }
    const k = /^([A-Za-z_][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!k) throw new Error(`Cannot read frontmatter line: ${line}`);
    key = k[1]!;
    const rest = k[2]?.trim() ?? "";
    if (rest === "[]") lists[key] = [];
    else if (rest !== "") scalars[key] = parseScalar(rest);
  }
  const id = scalars.id?.value;
  const title = scalars.title?.value;
  if (!id) throw new Error("Entry is missing an id");
  if (!title) throw new Error("Entry is missing a title");
  const status = (scalars.status?.value ?? "proposed") as EntryStatus;
  if (!STATUSES.includes(status)) throw new Error(`Entry ${id} has an unknown status: ${status}`);
  const lu = scalars.last_used;
  const count = Number.parseInt(scalars.use_count?.value ?? "0", 10);
  const sec = splitSections(m[2] ?? "");
  const entry: Entry = {
    id,
    title,
    symptoms: lists.symptoms ?? (scalars.symptoms ? [scalars.symptoms.value] : []),
    tags: lists.tags ?? [],
    status,
    created: scalars.created?.value ?? "",
    last_used: !lu || (!lu.quoted && /^(null|~)?$/i.test(lu.value)) ? null : lu.value,
    use_count: Number.isFinite(count) ? count : 0,
    found_by: scalars.found_by?.value ?? "unknown",
    cause: sec.cause ?? "",
    fix: sec.fix ?? "",
    notes: sec.notes ?? "",
  };
  if (maps.versions && Object.keys(maps.versions).length) entry.versions = maps.versions;
  if (scalars.merged_into?.value) entry.merged_into = scalars.merged_into.value;
  return entry;
}
