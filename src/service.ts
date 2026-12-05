// The one place the MCP server, the CLI, the hook and the dashboard call, so they all behave the
// same: lookups are redacted before they are logged, proposals are redacted and de-duplicated
// before they are saved, and nothing risky is ever written.
import { findDuplicates } from "./dedupe.js";
import { rank } from "./match.js";
import { normalizeError } from "./normalize.js";
import { redact, redactEntry } from "./redact.js";
import { Store } from "./store.js";
import type { EntryStatus, Match, NewEntry, Scope, StoredEntry } from "./types.js";
import { currentVersions, staleness } from "./versions.js";

export interface LookupOptions {
  includeProposed?: boolean;
  limit?: number;
  /** "mcp", "cli", "dashboard" or "hook". */
  via: string;
  scope?: Scope | "all";
  /** false skips the lookup log (dashboard searches). Default true. */
  log?: boolean;
}
export interface EntryPatch {
  title?: string;
  symptoms?: string[];
  tags?: string[];
  cause?: string;
  fix?: string;
  notes?: string;
}
export interface UpdateResult {
  saved?: StoredEntry;
  redactions: string[];
  refused?: string;
}
export type ProposeInput = NewEntry & { scope?: Scope; force?: boolean };
export interface ProposeResult {
  saved?: StoredEntry;
  duplicates?: Match[];
  redactions: string[];
  refused?: string;
}
export interface Stats {
  scopes: Record<Scope, { proposed: number; approved: number; retired: number; total: number; exists: boolean }>;
  stale: number;
  mostUsed: { id: string; scope: Scope; title: string; use_count: number }[];
  lookupsThisWeek: number;
  topProblems: { query: string; count: number; results: string[] }[];
  topEntries: { id: string; count: number }[];
  /** Normalized queries from this week that matched nothing. */
  unmatched: { query: string; count: number }[];
  /** Files that could not be read. */
  problems: { file: string; error: string }[];
}

const top = <T>(m: Map<string, T>, n: number, count: (v: T) => number) =>
  [...m.entries()].sort((a, b) => count(b[1]) - count(a[1])).slice(0, n);

export class Service {
  constructor(readonly store: Store = new Store()) {}

  lookup(text: string, opts: LookupOptions): Match[] {
    const scope = opts.scope ?? "all";
    const all = this.store.list(scope);
    const pool = all.filter((e) => e.status === "approved" || (opts.includeProposed && e.status === "proposed"));
    const matches = rank(text, pool, { limit: opts.limit ?? 5 });
    const query = normalizeError(redact(text).text).slice(0, 300);
    if (query && opts.log !== false) {
      const at = new Date().toISOString();
      for (const s of ["project", "global"] as const) {
        if (scope !== "all" && scope !== s) continue;
        if (!all.some((e) => e.scope === s)) continue; // only roots that have entries
        const results = matches.filter((m) => m.entry.scope === s).map((m) => m.entry.id);
        try {
          this.store.logLookup(s, { at, query, results, via: opts.via });
        } catch {
          /* logging must never break a lookup */
        }
      }
    }
    return matches;
  }

  propose(input: ProposeInput): ProposeResult {
    const scope = input.scope ?? "project";
    if (!input.title?.trim()) throw new Error("A title is required");
    if (!input.symptoms?.some((s) => s.trim())) throw new Error("At least one symptom is required");
    const r = redactEntry({
      ...input,
      symptoms: input.symptoms.filter((s) => s.trim()),
      status: input.status ?? "proposed",
    });
    if (r.refused) return { redactions: r.redactions, refused: r.refused };
    if (!input.force) {
      const dups = findDuplicates(r.entry, this.store.list("all"));
      if (dups.length) return { duplicates: dups, redactions: r.redactions };
    }
    const { scope: _s, force: _f, ...clean } = r.entry as ProposeInput;
    return { saved: this.store.create(scope, clean), redactions: r.redactions };
  }

  /** For people: like propose, but the status can be approved. */
  add(input: ProposeInput & { status?: EntryStatus }): ProposeResult {
    return this.propose(input);
  }

  /** Edits text fields of an entry: every field is redacted first, and nothing is written when one is refused. */
  update(scope: Scope, id: string, patch: EntryPatch): UpdateResult {
    const cur = this.store.get(scope, id);
    if (!cur) throw new Error(`No ${scope} entry with id "${id}"`);
    const str = (k: keyof EntryPatch): string | undefined => {
      const v = patch[k];
      if (v === undefined) return undefined;
      if (typeof v !== "string") throw new Error(`${k} must be text`);
      return v;
    };
    const list = (k: "symptoms" | "tags"): string[] | undefined => {
      const v = patch[k];
      if (v === undefined) return undefined;
      if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`${k} must be a list of text`);
      return v.map((x) => x.trim()).filter(Boolean);
    };
    const title = str("title")?.trim();
    if (title === "") throw new Error("A title is required");
    const symptoms = list("symptoms");
    if (symptoms && symptoms.length === 0) throw new Error("At least one symptom is required");
    const tags = list("tags");
    const kinds = new Set<string>();
    let refused: string | undefined;
    const one = (s: string): string => {
      const r = redact(s);
      for (const k of r.redactions) kinds.add(k);
      refused ??= r.refused;
      return r.text;
    };
    const out: Parameters<Store["update"]>[2] = {};
    if (title !== undefined) out.title = one(title);
    if (symptoms) out.symptoms = symptoms.map(one);
    if (tags) out.tags = tags.map(one);
    for (const k of ["cause", "fix", "notes"] as const) {
      const v = str(k);
      if (v !== undefined) out[k] = one(v);
    }
    if (refused) return { redactions: [...kinds], refused };
    return { saved: this.store.update(scope, id, out), redactions: [...kinds] };
  }

  recordUse(id: string, opts: { worked?: boolean; scope?: Scope; by?: string; note?: string } = {}): StoredEntry {
    const e = this.store.find(id, opts.scope);
    if (!e) throw new Error(`No entry with id "${id}"${opts.scope ? ` in ${opts.scope}` : ""}`);
    const use: { worked: boolean; by?: string; note?: string } = { worked: opts.worked ?? true };
    if (opts.by) use.by = opts.by;
    if (opts.note) use.note = redact(opts.note).text;
    return this.store.recordUse(e.scope, e.id, use);
  }

  stale(now = new Date(), staleDays = 90): { entry: StoredEntry; reasons: string[] }[] {
    const entries = this.store.list("all").filter((e) => e.status !== "retired");
    const tools = new Set(entries.flatMap((e) => Object.keys(e.versions ?? {})));
    const current = tools.size ? currentVersions([...tools]) : {};
    return entries
      .map((entry) => ({ entry, ...staleness(entry, now, current, staleDays) }))
      .filter((x) => x.stale)
      .map(({ entry, reasons }) => ({ entry, reasons }));
  }

  stats(now = new Date()): Stats {
    const entries = this.store.list("all");
    const problems = [...this.store.problems];
    const scopes = {} as Stats["scopes"];
    for (const s of ["project", "global"] as const) {
      const mine = entries.filter((e) => e.scope === s);
      scopes[s] = {
        proposed: mine.filter((e) => e.status === "proposed").length,
        approved: mine.filter((e) => e.status === "approved").length,
        retired: mine.filter((e) => e.status === "retired").length,
        total: mine.length,
        exists: mine.length > 0,
      };
    }
    const queries = new Map<string, { count: number; results: Set<string> }>();
    const ids = new Map<string, number>();
    const unmatched = new Map<string, number>();
    let lookups = 0;
    for (const s of ["project", "global"] as const) {
      for (const ev of this.store.readLookups(s, 7)) {
        lookups++;
        const q = queries.get(ev.query) ?? { count: 0, results: new Set<string>() };
        q.count++;
        for (const r of ev.results) {
          q.results.add(r);
          ids.set(r, (ids.get(r) ?? 0) + 1);
        }
        queries.set(ev.query, q);
        if (ev.results.length === 0) unmatched.set(ev.query, (unmatched.get(ev.query) ?? 0) + 1);
      }
    }
    return {
      scopes,
      stale: this.stale(now).length,
      mostUsed: entries
        .filter((e) => e.use_count > 0)
        .sort((a, b) => b.use_count - a.use_count)
        .slice(0, 10)
        .map((e) => ({ id: e.id, scope: e.scope, title: e.title, use_count: e.use_count })),
      lookupsThisWeek: lookups,
      topProblems: top(queries, 10, (v) => v.count).map(([query, v]) => ({ query, count: v.count, results: [...v.results] })),
      topEntries: top(ids, 10, (n) => n).map(([id, count]) => ({ id, count })),
      unmatched: top(unmatched, 10, (n) => n).map(([query, count]) => ({ query, count })),
      problems,
    };
  }
}
