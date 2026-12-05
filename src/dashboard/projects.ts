// One dashboard, many projects: keeps one Service per registered project (created lazily, cached),
// all sharing the global runbook, and answers which one a request means. The registry is read on
// every call, so a project registered after the dashboard started shows up at once.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { findProject, hiddenProjectIds, listProjects, projectEntry, removeProject } from "../registry.js";
import { Service } from "../service.js";
import { Store } from "../store.js";
import type { ProjectEntry, Scope } from "../types.js";

export interface ProjectInfo extends ProjectEntry {
  counts: Counts;
  current: boolean;
}
export interface Counts {
  approved: number;
  proposed: number;
  retired: number;
  stale: number;
}

export function countsOf(service: Service, scope: Scope): Counts {
  const entries = service.store.list(scope);
  const n = (s: string) => entries.filter((e) => e.status === s).length;
  const stale = service.stale().filter((x) => x.entry.scope === scope).length;
  return { approved: n("approved"), proposed: n("proposed"), retired: n("retired"), stale };
}

export class ProjectsHub {
  private cache = new Map<string, Service>();

  /** `main` is the Service the dashboard was started with; `registryFile` defaults to the user's registry. */
  constructor(
    readonly main: Service,
    private registryFile?: string,
  ) {}

  private get file(): string | undefined {
    return this.registryFile;
  }

  /** The project folder the dashboard was started in, as a registry entry. */
  private get mainEntry(): ProjectEntry {
    return projectEntry(dirname(this.main.store.projectDir));
  }
  private mainExists(): boolean {
    return existsSync(this.main.store.projectDir);
  }

  /** The projects shown: the registered ones, plus the one the dashboard started in unless it was removed. */
  entries(): ProjectEntry[] {
    const list = listProjects(this.file);
    const m = this.mainEntry;
    if (this.mainExists() && !list.some((p) => p.id === m.id) && !hiddenProjectIds(this.file).has(m.id)) list.push(m);
    return list.sort((a, b) => a.name.localeCompare(b.name) || a.root.localeCompare(b.root));
  }

  /** What a request without ?project= means: where the dashboard started, else the first project, else global only. */
  defaultProject(): { id: string | undefined; service: Service } {
    if (this.mainExists()) return { id: this.mainEntry.id, service: this.main };
    const first = listProjects(this.file)[0];
    if (first) return { id: first.id, service: this.forEntry(first) };
    return { id: undefined, service: this.main };
  }

  private forEntry(e: ProjectEntry): Service {
    const key = `${e.id}|${e.root}`;
    let s = this.cache.get(key);
    if (!s) {
      s = new Service(new Store({ projectDir: join(e.root, ".dejafix"), globalDir: this.main.store.globalDir }));
      this.cache.set(key, s);
    }
    return s;
  }

  /** The Service for `?project=<id>`; throws "No project ..." (answered 404) for an id nobody registered. */
  service(id?: string | null): Service {
    if (!id) return this.defaultProject().service;
    if (this.mainExists() && id === this.mainEntry.id) return this.main;
    const e = findProject(id, this.file);
    if (!e) throw new Error(`No project "${id}" is registered.`);
    return this.forEntry(e);
  }

  list() {
    const current = this.defaultProject().id;
    return {
      projects: this.entries().map((e): ProjectInfo => ({ ...e, counts: countsOf(this.serviceFor(e), "project"), current: e.id === current })),
      global: { root: this.main.store.globalDir, counts: countsOf(this.main, "global") },
    };
  }

  private serviceFor(e: ProjectEntry): Service {
    return this.mainExists() && e.id === this.mainEntry.id ? this.main : this.forEntry(e);
  }

  /** Takes a project off the list. Throws "No project ..." for an unknown id. */
  remove(id: string): ProjectEntry {
    const known = this.entries().find((p) => p.id === id);
    const removed = known ? removeProject(known.root, this.file) : undefined;
    if (!removed) throw new Error(`No project "${id}" is registered.`);
    for (const k of [...this.cache.keys()]) if (k.startsWith(`${id}|`)) this.cache.delete(k);
    return removed;
  }

  /** Every runbook folder to watch, keyed by folder, with the project it belongs to ("global" for the shared one). */
  watchTargets(): Map<string, { dir: string; scope: Scope; project: string }> {
    const out = new Map<string, { dir: string; scope: Scope; project: string }>();
    for (const e of this.entries()) {
      const dir = join(e.root, ".dejafix");
      out.set(dir, { dir, scope: "project", project: e.id });
    }
    const g = this.main.store.globalDir;
    out.set(g, { dir: g, scope: "global", project: "global" });
    return out;
  }
}
