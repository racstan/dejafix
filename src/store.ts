// The folders and files: finds the project and global runbook roots, and reads and writes entry
// files and the two logs (log/lookups.jsonl, log/uses.jsonl). Writes are atomic (temp file +
// rename). A missing root is just empty; reading never creates anything.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { parseEntry, serializeEntry, slugify } from "./entry.js";
import type { Entry, EntryStatus, LookupEvent, NewEntry, Scope, StoredEntry, UseEvent } from "./types.js";

export const ROOT_NAME = ".dejafix";

/** Nearest ancestor holding `.dejafix/`; else `.dejafix` under the nearest folder with `.git`; else under cwd. */
export function projectRoot(cwd: string): string {
  const start = resolve(cwd);
  const up = (test: (dir: string) => boolean): string | undefined => {
    let dir = start;
    for (;;) {
      if (test(dir)) return dir;
      const parent = dirname(dir);
      if (parent === dir || dir === parse(dir).root) return undefined;
      dir = parent;
    }
  };
  const isDir = (p: string) => {
    try {
      return statSync(p).isDirectory();
    } catch {
      return false;
    }
  };
  const withRoot = up((d) => isDir(join(d, ROOT_NAME)));
  if (withRoot) return join(withRoot, ROOT_NAME);
  const withGit = up((d) => existsSync(join(d, ".git")));
  return join(withGit ?? start, ROOT_NAME);
}

export function globalRoot(): string {
  return process.env.DEJAFIX_HOME ? resolve(process.env.DEJAFIX_HOME) : join(homedir(), ROOT_NAME);
}

const README = `# .dejafix

Known problems and their fixes, one Markdown file per problem. Agents and people look them up by
error text (\`dejafix lookup "<error>"\`). Commit this folder so the whole team shares it.

- Each \`<id>.md\` has the symptoms (error text), the cause and the fix.
- New entries start as "proposed" until a person approves them (\`dejafix review\`).
- \`log/\` holds local usage logs and is git-ignored.

More: https://github.com/dejafix/dejafix
`;

/** Creates the folder, log/, a .gitignore for log/ and a short README. Safe to run again. */
export function ensureRoot(dir: string): void {
  mkdirSync(join(dir, "log"), { recursive: true });
  const gi = join(dir, ".gitignore");
  if (!existsSync(gi)) writeFileSync(gi, "log/\n");
  const rd = join(dir, "README.md");
  if (!existsSync(rd)) writeFileSync(rd, README);
}

function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  writeFileSync(tmp, text);
  for (let i = 0; ; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (e) {
      if (i >= 5) {
        try {
          unlinkSync(tmp);
        } catch {
          /* ignore */
        }
        throw e;
      }
    }
  }
}

export interface StoreOptions {
  projectDir?: string;
  globalDir?: string;
}
export interface ListFilter {
  status?: EntryStatus;
  tag?: string;
}
export interface Problem {
  file: string;
  error: string;
}

export class Store {
  readonly projectDir: string;
  readonly globalDir: string;
  /** Files skipped by the last list() because they did not parse. */
  problems: Problem[] = [];

  constructor(opts: StoreOptions = {}) {
    this.projectDir = opts.projectDir ?? projectRoot(process.cwd());
    this.globalDir = opts.globalDir ?? globalRoot();
  }

  dir(scope: Scope): string {
    return scope === "project" ? this.projectDir : this.globalDir;
  }

  list(scope: Scope | "all", filter: ListFilter = {}): StoredEntry[] {
    this.problems = [];
    const scopes: Scope[] = scope === "all" ? ["project", "global"] : [scope];
    const out: StoredEntry[] = [];
    for (const s of scopes) {
      for (const file of this.files(s)) {
        try {
          const e = parseEntry(readFileSync(file, "utf8"));
          out.push({ ...e, scope: s, file });
        } catch (err) {
          this.problems.push({ file, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }
    return out.filter((e) => (!filter.status || e.status === filter.status) && (!filter.tag || e.tags.includes(filter.tag)));
  }

  private files(scope: Scope): string[] {
    const dir = this.dir(scope);
    try {
      return readdirSync(dir)
        .filter((f) => f.toLowerCase().endsWith(".md") && f.toLowerCase() !== "readme.md")
        .sort()
        .map((f) => join(dir, f));
    } catch {
      return [];
    }
  }

  get(scope: Scope, id: string): StoredEntry | undefined {
    const direct = join(this.dir(scope), `${id}.md`);
    if (/^[\w.-]+$/.test(id) && existsSync(direct)) {
      try {
        return { ...parseEntry(readFileSync(direct, "utf8")), scope, file: direct };
      } catch {
        return undefined;
      }
    }
    return this.list(scope).find((e) => e.id === id);
  }

  /** The entry with this id in the given scope, or (no scope) the project first, then global. */
  find(id: string, scope?: Scope): StoredEntry | undefined {
    if (scope) return this.get(scope, id);
    return this.get("project", id) ?? this.get("global", id);
  }

  private save(e: StoredEntry): StoredEntry {
    writeAtomic(e.file, serializeEntry(e));
    return e;
  }

  create(scope: Scope, n: NewEntry): StoredEntry {
    const dir = this.dir(scope);
    ensureRoot(dir);
    const taken = new Set(this.files(scope).map((f) => parse(f).name.toLowerCase()));
    const base = slugify(n.title);
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}-${i}`.slice(-70);
    const entry: Entry = {
      id,
      title: n.title.trim(),
      symptoms: n.symptoms,
      tags: n.tags ?? [],
      status: n.status ?? "proposed",
      created: new Date().toISOString(),
      last_used: null,
      use_count: 0,
      found_by: n.found_by?.trim() || "unknown",
      cause: n.cause,
      fix: n.fix,
      notes: n.notes ?? "",
    };
    if (n.versions && Object.keys(n.versions).length) entry.versions = n.versions;
    return this.save({ ...entry, scope, file: join(dir, `${id}.md`) });
  }

  private need(scope: Scope, id: string): StoredEntry {
    const e = this.get(scope, id);
    if (!e) throw new Error(`No ${scope} entry with id "${id}"`);
    return e;
  }

  update(
    scope: Scope,
    id: string,
    patch: Partial<Pick<Entry, "title" | "symptoms" | "tags" | "cause" | "fix" | "notes" | "status" | "versions">>,
  ): StoredEntry {
    const e = this.need(scope, id);
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (e as unknown as Record<string, unknown>)[k] = v;
    return this.save(e);
  }

  setStatus(scope: Scope, id: string, status: EntryStatus): StoredEntry {
    return this.update(scope, id, { status });
  }

  recordUse(scope: Scope, id: string, use: { worked: boolean; by?: string; note?: string }): StoredEntry {
    const e = this.need(scope, id);
    const at = new Date().toISOString();
    if (use.worked) {
      e.use_count += 1;
      e.last_used = at;
      this.save(e);
    }
    const ev: UseEvent = { at, id, worked: use.worked };
    if (use.by) ev.by = use.by;
    if (use.note) ev.note = use.note;
    this.append(scope, "uses.jsonl", ev);
    return e;
  }

  /** Folds `from` into `target`: union of symptoms and tags, summed use_count, latest last_used; `from` is retired. */
  merge(scope: Scope, targetId: string, fromScope: Scope, fromId: string): StoredEntry {
    if (scope === fromScope && targetId === fromId) throw new Error("Cannot merge an entry into itself");
    const t = this.need(scope, targetId);
    const f = this.need(fromScope, fromId);
    t.symptoms = [...new Set([...t.symptoms, ...f.symptoms])];
    t.tags = [...new Set([...t.tags, ...f.tags])];
    t.use_count += f.use_count;
    if ((f.last_used ?? "") > (t.last_used ?? "")) t.last_used = f.last_used;
    const note = `Merged from ${f.id}${f.notes.trim() ? `:\n\n${f.notes.trim()}` : ""}`;
    t.notes = t.notes.trim() ? `${t.notes.trim()}\n\n${note}` : note;
    this.save(t);
    f.status = "retired";
    f.merged_into = t.id;
    this.save(f);
    return t;
  }

  private append(scope: Scope, name: string, ev: object): void {
    const dir = this.dir(scope);
    if (!existsSync(dir)) return;
    mkdirSync(join(dir, "log"), { recursive: true });
    appendFileSync(join(dir, "log", name), `${JSON.stringify(ev)}\n`);
  }

  logLookup(scope: Scope, event: LookupEvent): void {
    this.append(scope, "lookups.jsonl", event);
  }

  private readLog<T extends { at: string }>(scope: Scope, name: string, sinceDays?: number): T[] {
    let text: string;
    try {
      text = readFileSync(join(this.dir(scope), "log", name), "utf8");
    } catch {
      return [];
    }
    const cutoff = sinceDays === undefined ? 0 : Date.now() - sinceDays * 86_400_000;
    const out: T[] = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line) as T;
        if (Date.parse(ev.at) >= cutoff) out.push(ev);
      } catch {
        /* skip a damaged line */
      }
    }
    return out;
  }

  readLookups(scope: Scope, sinceDays?: number): LookupEvent[] {
    return this.readLog<LookupEvent>(scope, "lookups.jsonl", sinceDays);
  }

  readUses(scope: Scope, id?: string): UseEvent[] {
    const all = this.readLog<UseEvent>(scope, "uses.jsonl");
    return id ? all.filter((u) => u.id === id) : all;
  }
}
