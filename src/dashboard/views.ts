// Pure functions that build the dashboard's JSON views from the Service. No HTTP in here, so they
// are easy to test. Tool version checks (which spawn processes) are cached per process in versions.ts.
import { existsSync } from "node:fs";
import { dirname, relative } from "node:path";
import { rank } from "../match.js";
import { errorLines, normalizeError } from "../normalize.js";
import { formatLookup, VERSION } from "../server.js";
import { projectEntry } from "../registry.js";
import type { Service } from "../service.js";
import type { EntryStatus, LookupEvent, Scope, StoredEntry, UseEvent } from "../types.js";

export type ScopeFilter = Scope | "all";

export interface Summary {
  id: string;
  scope: Scope;
  title: string;
  status: EntryStatus;
  symptoms: string[];
  tags: string[];
  use_count: number;
  last_used: string | null;
  created: string;
  found_by: string;
}

export function parseScope(v: string | null | undefined, fallback: ScopeFilter = "all"): ScopeFilter {
  if (v === undefined || v === null || v === "") return fallback;
  if (v === "project" || v === "global" || v === "all") return v;
  throw new Error(`Bad scope "${v}": use project, global or all`);
}

export function parseOneScope(v: string): Scope {
  if (v === "project" || v === "global") return v;
  throw new Error(`Bad scope "${v}": use project or global`);
}

export const summaryOf = (e: StoredEntry): Summary => ({
  id: e.id,
  scope: e.scope,
  title: e.title,
  status: e.status,
  symptoms: e.symptoms,
  tags: e.tags,
  use_count: e.use_count,
  last_used: e.last_used,
  created: e.created,
  found_by: e.found_by,
});

const scopesOf = (scope: ScopeFilter): Scope[] => (scope === "all" ? ["project", "global"] : [scope]);

export function infoView(service: Service) {
  const root = (scope: Scope) => {
    const dir = service.store.dir(scope);
    return { dir, exists: existsSync(dir), count: service.store.list(scope).length };
  };
  return { app: "dejafix", version: VERSION, projectId: projectEntry(dirname(service.store.projectDir)).id, roots: { project: root("project"), global: root("global") } };
}

const top = <T>(m: Map<string, T>, n: number, count: (v: T) => number) => [...m.entries()].sort((a, b) => count(b[1]) - count(a[1])).slice(0, n);

export function summaryView(service: Service, scope: ScopeFilter, now = new Date()) {
  const store = service.store;
  const entries = store.list(scope);
  const problems = [...store.problems];
  const count = (s: EntryStatus) => entries.filter((e) => e.status === s).length;
  const staleKeys = new Set(service.stale(now).map((x) => `${x.entry.scope}:${x.entry.id}`));
  const stale = entries.filter((e) => staleKeys.has(`${e.scope}:${e.id}`)).length;
  const titles = new Map(entries.map((e) => [`${e.scope}:${e.id}`, e.title]));

  const events: (LookupEvent & { scope: Scope })[] = [];
  for (const s of scopesOf(scope)) for (const ev of store.readLookups(s)) events.push({ ...ev, scope: s });
  events.sort((a, b) => b.at.localeCompare(a.at));
  const cutoff = now.getTime() - 7 * 86_400_000;
  const week = events.filter((e) => Date.parse(e.at) >= cutoff);

  const queries = new Map<string, { count: number; results: { id: string; title: string }[] }>();
  const unmatched = new Map<string, number>();
  for (const ev of week) {
    const q = queries.get(ev.query) ?? { count: 0, results: [] };
    q.count++;
    for (const id of ev.results) {
      if (!q.results.some((r) => r.id === id)) q.results.push({ id, title: titles.get(`${ev.scope}:${id}`) ?? id });
    }
    queries.set(ev.query, q);
    if (ev.results.length === 0) unmatched.set(ev.query, (unmatched.get(ev.query) ?? 0) + 1);
  }

  return {
    counts: { approved: count("approved"), proposed: count("proposed"), stale, retired: count("retired") },
    mostUsed: entries
      .filter((e) => e.use_count > 0)
      .sort((a, b) => b.use_count - a.use_count || a.title.localeCompare(b.title))
      .slice(0, 8)
      .map(summaryOf),
    recentLookups: events.slice(0, 15).map((ev) => ({ ...ev, titles: ev.results.map((id) => titles.get(`${ev.scope}:${id}`) ?? id) })),
    topProblems: top(queries, 8, (v) => v.count).map(([query, v]) => ({ query, count: v.count, results: v.results })),
    unmatched: top(unmatched, 8, (n) => n).map(([query, count]) => ({ query, count })),
    lookupsThisWeek: week.length,
    problems,
  };
}

export function entriesView(service: Service, scope: ScopeFilter, status?: string, q?: string) {
  if (status && status !== "proposed" && status !== "approved" && status !== "retired") throw new Error(`Bad status "${status}"`);
  let list = service.store.list(scope, status ? { status: status as EntryStatus } : {});
  const needle = q?.trim().toLowerCase();
  if (needle) {
    list = list.filter((e) => [e.title, ...e.symptoms, ...e.tags].some((t) => t.toLowerCase().includes(needle)));
  }
  const byUse = (a: StoredEntry, b: StoredEntry) => b.use_count - a.use_count || a.title.localeCompare(b.title);
  const proposed = list.filter((e) => e.status === "proposed").sort((a, b) => b.created.localeCompare(a.created));
  const rest = list.filter((e) => e.status !== "proposed").sort(byUse);
  return { entries: [...proposed, ...rest].map(summaryOf) };
}

const similarOf = (service: Service, entry: StoredEntry) => {
  const others = service.store.list("all").filter((e) => !(e.scope === entry.scope && e.id === entry.id));
  const best = new Map<string, { id: string; scope: Scope; title: string; status: EntryStatus; score: number }>();
  for (const q of [...entry.symptoms, entry.title]) {
    if (!q.trim()) continue;
    for (const m of rank(q, others, { limit: 10, minScore: 0.45 })) {
      const key = `${m.entry.scope}:${m.entry.id}`;
      if (!best.has(key) || best.get(key)!.score < m.score)
        best.set(key, { id: m.entry.id, scope: m.entry.scope, title: m.entry.title, status: m.entry.status, score: m.score });
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, 5);
};

export function entryView(service: Service, scope: Scope, id: string, now = new Date()) {
  const e = service.store.get(scope, id);
  if (!e) throw new Error(`No ${scope} entry with id "${id}"`);
  const uses: UseEvent[] = service.store.readUses(scope, id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
  const hit = service.stale(now).find((x) => x.entry.scope === scope && x.entry.id === id);
  return {
    entry: { ...e, file: relative(service.store.dir(scope), e.file).split("\\").join("/") },
    uses,
    similar: similarOf(service, e),
    stale: { stale: Boolean(hit), reasons: hit?.reasons ?? [] },
  };
}

export function staleView(service: Service, scope: ScopeFilter, now = new Date()) {
  return {
    entries: service
      .stale(now)
      .filter((x) => scope === "all" || x.entry.scope === scope)
      .map((x) => ({ ...summaryOf(x.entry), reasons: x.reasons })),
  };
}

export function searchView(service: Service, text: string, includeProposed: boolean, scope: ScopeFilter) {
  const matches = service.lookup(text, { via: "dashboard", includeProposed, scope, limit: 10, log: false });
  return {
    normalized: normalizeError(text),
    lines: errorLines(text),
    matches: matches.map((m) => ({ score: m.score, matched: m.matched, entry: { ...summaryOf(m.entry), cause: m.entry.cause, fix: m.entry.fix } })),
    agentText: formatLookup(matches),
  };
}
