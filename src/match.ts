// Ranks entries against an error text. Each symptom (and the title, a bit weaker) is compared with
// the whole query and with each error-looking line of it. A pair scores the best of:
//   - regex symptom hit: 1.0 (tested on raw and normalized query)
//   - containment of one in the other (after squashing punctuation): 0.8 + 0.15 * length ratio,
//     only when the contained text is distinctive (token weight >= 2), so "error" alone never wins
//   - blend: 0.6 * weighted token overlap + 0.4 * character-trigram Dice
// Token weights: stopwords and <placeholders> count little; error codes (EADDRINUSE, 401) a lot.
// Default threshold 0.35 keeps unrelated text out; ties go to approved, then use_count, then last_used.
import { errorLines, normalizeError } from "./normalize.js";
import type { Match, StoredEntry } from "./types.js";

const STOP = new Set(
  "a an the is are was were be been to of in on at for with and or not no it its this that from by as but if then else do does did has have had can could will would should i you we they he she me my your our there here error errors".split(
    " ",
  ),
);
const TITLE_FACTOR = 0.9;

function squash(n: string): string {
  return n.replace(/[^a-z0-9<>]+/g, " ").trim();
}
function tokens(sq: string): string[] {
  return sq.split(" ").filter(Boolean);
}
function weight(t: string): number {
  if (/^<.+>$/.test(t)) return 0.15;
  if (STOP.has(t)) return 0.2;
  if (/^e[a-z]{3,}$/.test(t) || /^[45]\d\d$/.test(t) || /^err_/.test(t)) return 3;
  if (/^\d+$/.test(t)) return 0.6;
  return 1 + Math.min(t.length, 12) / 6;
}
function trigrams(sq: string): Map<string, number> {
  const m = new Map<string, number>();
  const p = ` ${sq} `;
  for (let i = 0; i + 3 <= p.length; i++) {
    const g = p.slice(i, i + 3);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}
function dice(a: string, b: string): number {
  if (a.length < 3 || b.length < 3) return a === b ? 1 : 0;
  const x = trigrams(a);
  const y = trigrams(b);
  let common = 0;
  let nx = 0;
  let ny = 0;
  for (const v of x.values()) nx += v;
  for (const v of y.values()) ny += v;
  for (const [g, c] of x) common += Math.min(c, y.get(g) ?? 0);
  return (2 * common) / (nx + ny);
}

interface Prepared {
  sq: string;
  toks: string[];
}
function prep(normalized: string): Prepared {
  const sq = squash(normalized);
  return { sq, toks: tokens(sq) };
}

function sumW(ts: Iterable<string>): number {
  let s = 0;
  for (const t of ts) s += weight(t);
  return s;
}

/** Similarity of two prepared texts, 0..1. `a` is the query side, `b` the symptom/title. */
function similarity(a: Prepared, b: Prepared): number {
  if (!a.sq || !b.sq) return 0;
  const setA = new Set(a.toks);
  const setB = new Set(b.toks);
  let best = 0;
  const [short, long] = a.sq.length <= b.sq.length ? [a, b] : [b, a];
  if (long.sq.includes(short.sq) && sumW(new Set(short.toks)) >= 2) {
    best = 0.8 + 0.15 * (short.sq.length / long.sq.length);
  }
  const common = [...setB].filter((t) => setA.has(t));
  const wB = sumW(setB);
  const wUnion = sumW(new Set([...setA, ...setB]));
  const coverage = wB ? sumW(common) / wB : 0;
  const jaccard = wUnion ? sumW(common) / wUnion : 0;
  const token = 0.7 * coverage + 0.3 * jaccard;
  const blend = 0.6 * token + 0.4 * dice(a.sq, b.sq);
  return Math.max(best, blend);
}

function asRegex(symptom: string): RegExp | undefined {
  const m = /^\/(.+)\/([a-z]*)$/s.exec(symptom.trim());
  if (!m) return undefined;
  try {
    return new RegExp(m[1]!, m[2]!.replace(/[gy]/g, ""));
  } catch {
    return undefined;
  }
}

export function rank(query: string, entries: StoredEntry[], opts: { limit?: number; minScore?: number } = {}): Match[] {
  const limit = opts.limit ?? 5;
  const minScore = opts.minScore ?? 0.35;
  const normalizedWhole = normalizeError(query);
  if (!normalizedWhole) return [];
  const variants: Prepared[] = [prep(normalizedWhole)];
  const lines = errorLines(query);
  if (lines.length > 1 || (lines[0] && normalizeError(lines[0]) !== normalizedWhole)) {
    for (const l of lines) variants.push(prep(normalizeError(l)));
  }

  const out: Match[] = [];
  for (const entry of entries) {
    if (entry.status === "retired") continue;
    let best = 0;
    let matched = "";
    for (const sym of entry.symptoms) {
      const re = asRegex(sym);
      let s = 0;
      if (re) {
        if (re.test(query) || re.test(normalizedWhole)) s = 1;
      } else {
        const p = prep(normalizeError(sym));
        for (const v of variants) s = Math.max(s, similarity(v, p));
      }
      if (s > best) {
        best = s;
        matched = sym;
      }
    }
    const tp = prep(normalizeError(entry.title));
    for (const v of variants) {
      const s = similarity(v, tp) * TITLE_FACTOR;
      if (s > best) {
        best = s;
        matched = entry.title;
      }
    }
    if (best >= minScore) out.push({ entry, score: Math.min(1, best), matched });
  }
  out.sort((x, y) => {
    if (Math.abs(x.score - y.score) > 1e-9) return y.score - x.score;
    const a = (y.entry.status === "approved" ? 1 : 0) - (x.entry.status === "approved" ? 1 : 0);
    if (a) return a;
    if (y.entry.use_count !== x.entry.use_count) return y.entry.use_count - x.entry.use_count;
    return (y.entry.last_used ?? "").localeCompare(x.entry.last_used ?? "");
  });
  return out.slice(0, limit);
}
