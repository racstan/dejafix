// Typed client for the dashboard's JSON API (see docs/architecture.md, Dashboard). The types mirror
// what src/dashboard/views.ts and routes/ answer. Every change is a POST that carries an
// `x-dejafix: <kind>` header and the page's token (the <meta name="dejafix-token"> the server put in index.html).
import type { EntryStatus, LookupEvent, Scope, UseEvent } from "../types.js";
import type { ScopeSel } from "./route.js";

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

export interface Info {
  app: string;
  version: string;
  projectId?: string;
  roots: Record<Scope, { dir: string; exists: boolean; count: number }>;
}

export interface SummaryData {
  counts: { approved: number; proposed: number; stale: number; retired: number };
  mostUsed: Summary[];
  recentLookups: (LookupEvent & { scope: Scope; titles: string[] })[];
  topProblems: { query: string; count: number; results: { id: string; title: string }[] }[];
  unmatched: { query: string; count: number }[];
  lookupsThisWeek: number;
  problems: { file: string; error: string }[];
}

export interface Counts {
  approved: number;
  proposed: number;
  retired: number;
  stale: number;
}

export interface ProjectInfo {
  id: string;
  name: string;
  root: string;
  counts: Counts;
  /** The dashboard's default project. */
  current: boolean;
}

export interface ProjectsData {
  projects: ProjectInfo[];
  global: { root: string; counts: Counts };
}

export interface EntriesData {
  entries: Summary[];
}

export interface FullEntry extends Summary {
  versions?: Record<string, string>;
  merged_into?: string;
  cause: string;
  fix: string;
  notes: string;
  file: string;
}

export interface SimilarEntry {
  id: string;
  scope: Scope;
  title: string;
  status: EntryStatus;
  score: number;
}

export interface EntryData {
  entry: FullEntry;
  uses: UseEvent[];
  similar: SimilarEntry[];
  stale: { stale: boolean; reasons: string[] };
}

export interface StaleData {
  entries: (Summary & { reasons: string[] })[];
}

export interface SearchData {
  normalized: string;
  lines: string[];
  matches: { score: number; matched: string; entry: Summary & { cause: string; fix: string } }[];
  agentText: string;
}

/** What the add and edit routes answer: the saved entry, or why not. */
export interface SaveAnswer {
  entry?: Summary;
  redactions?: string[];
  refused?: string;
  duplicates?: SimilarEntry[];
  error?: string;
}

export interface NewEntryBody {
  title: string;
  symptoms: string[];
  cause: string;
  fix: string;
  notes?: string;
  tags?: string[];
  scope: Scope;
  status: "approved" | "proposed";
  force?: boolean;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "text">>;

/** Headers for a change: the kind of change, the page token and JSON. */
export const postHeaders = (kind: string, token: string): Record<string, string> => ({
  "content-type": "application/json",
  "x-dejafix": kind,
  "x-dejafix-token": token,
});

/** The project the page shows ("" = the dashboard's default). App sets it; every project call adds it. */
let selectedProject = "";
export const setSelectedProject = (id: string | undefined): void => void (selectedProject = id ?? "");
export const getSelectedProject = (): string => selectedProject;

export const scopeQuery = (scope: ScopeSel, extra: Record<string, string | undefined> = {}): string => {
  const q = new URLSearchParams();
  if (selectedProject) q.set("project", selectedProject);
  if (scope !== "all") q.set("scope", scope);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
};

const entryPath = (scope: Scope, id: string, tail = "") => `/api/entries/${scope}/${encodeURIComponent(id)}${tail}${scopeQuery("all")}`;

export function createApi(fetchFn: FetchLike, getToken: () => string) {
  async function call<T>(path: string, init: RequestInit | undefined, accept: number[] = []): Promise<{ status: number; data: T }> {
    let res;
    try {
      res = await fetchFn(path, init);
    } catch {
      throw new ApiError("Could not reach dejafix. Is `dejafix dashboard` still running?", 0);
    }
    const raw = await res.text();
    let data: unknown = {};
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      /* not JSON: handled below */
    }
    if (!res.ok && !accept.includes(res.status)) {
      const msg = (data as { error?: string }).error;
      throw new ApiError(msg ?? `Something went wrong (${res.status}).`, res.status);
    }
    return { status: res.status, data: data as T };
  }
  const get = async <T>(path: string): Promise<T> => (await call<T>(path, undefined)).data;
  const post = <T>(kind: string, path: string, body: unknown, accept: number[] = []) =>
    call<T>(path, { method: "POST", headers: postHeaders(kind, getToken()), body: JSON.stringify(body) }, accept);

  return {
    info: () => get<Info>(`/api/info${scopeQuery("all")}`),
    projects: () => get<ProjectsData>("/api/projects"),
    removeProject: (id: string) => post<{ ok?: boolean }>("remove", "/api/projects/remove", { id }),
    summary: (scope: ScopeSel) => get<SummaryData>(`/api/summary${scopeQuery(scope)}`),
    entries: (scope: ScopeSel, status?: EntryStatus, q?: string) => get<EntriesData>(`/api/entries${scopeQuery(scope, { status, q })}`),
    entry: (scope: Scope, id: string) => get<EntryData>(entryPath(scope, id)),
    stale: (scope: ScopeSel) => get<StaleData>(`/api/stale${scopeQuery(scope)}`),
    search: async (text: string, includeProposed: boolean, scope: ScopeSel) =>
      (await post<SearchData>("search", `/api/search${scopeQuery("all")}`, { text, includeProposed, scope })).data,
    /** 201 saved, 409 duplicates, 422 refused: all come back as `{ status, data }`. */
    add: (body: NewEntryBody) => post<SaveAnswer>("add", `/api/entries${scopeQuery("all")}`, body, [409, 422]),
    edit: (scope: Scope, id: string, patch: Partial<Pick<FullEntry, "title" | "symptoms" | "tags" | "cause" | "fix" | "notes">>) =>
      post<SaveAnswer>("edit", entryPath(scope, id), patch, [422]),
    setStatus: (scope: Scope, id: string, status: EntryStatus) => post<SaveAnswer>("status", entryPath(scope, id, "/status"), { status }),
    /** Merges `from` INTO the entry named first: `from` becomes retired. */
    merge: (scope: Scope, id: string, from: { scope: Scope; id: string }) => post<SaveAnswer>("merge", entryPath(scope, id, "/merge"), { from }),
  };
}

export type Api = ReturnType<typeof createApi>;

const pageToken = (): string => document.querySelector<HTMLMetaElement>('meta[name="dejafix-token"]')?.content ?? "";

export const api: Api = createApi((url, init) => fetch(url, init), pageToken);
