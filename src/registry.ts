// The per-user list of project folders that use dejafix, so one dashboard can show all of them.
// Each entry only says where a folder is; the project's own `.dejafix/` stays the source of truth.
// Pattern copied from Progressor's registry. A missing or broken file is an empty list.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { slugify } from "./entry.js";
import { ROOT_NAME, globalRoot } from "./store.js";
import type { ProjectEntry } from "./types.js";

/** `<globalRoot()>/projects.json`, or the file named by `DEJAFIX_REGISTRY`. */
export function defaultRegistryFile(): string {
  return process.env.DEJAFIX_REGISTRY || join(globalRoot(), "projects.json");
}

/** Paths compare without case on Windows, where C:\App and c:\app are the same folder. */
export const pathKey = (root: string): string => (process.platform === "win32" ? resolve(root).toLowerCase() : resolve(root));

export function projectEntry(root: string): ProjectEntry {
  const full = resolve(root);
  const name = basename(full) || full;
  const hash = createHash("sha1").update(pathKey(full)).digest("hex").slice(0, 6);
  return { id: `${slugify(name) || "project"}-${hash}`, name, root: full };
}

const isEntry = (p: any): p is ProjectEntry => typeof p?.id === "string" && typeof p?.name === "string" && typeof p?.root === "string";

function readList(file: string, key: string): ProjectEntry[] {
  try {
    const data = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const list = data?.[key];
    return Array.isArray(list) ? list.filter(isEntry).map(({ id, name, root }) => ({ id, name, root })) : [];
  } catch {
    return [];
  }
}

function writeList(file: string, key: string, list: ProjectEntry[]): void {
  mkdirSync(dirname(file), { recursive: true });
  const text = `${JSON.stringify({ [key]: list }, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, text);
  }
}

/** Removed projects live beside the registry, so they stay hidden until registered again explicitly. */
const hiddenFile = (file: string) => `${file}.hidden`;

const byName = (a: ProjectEntry, b: ProjectEntry) => a.name.localeCompare(b.name) || a.root.localeCompare(b.root);

/**
 * Adds a project folder if it is not there yet. With `unhide` (the default) a project the person
 * removed from the list comes back; without it, it stays removed (an agent starting there is not
 * the person asking for it again). Returns its entry.
 */
export function registerProject(root: string, file = defaultRegistryFile(), unhide = true): ProjectEntry {
  const entry = projectEntry(root);
  const hidden = readList(hiddenFile(file), "hidden");
  if (hidden.some((h) => h.id === entry.id)) {
    if (!unhide) return entry;
    writeList(hiddenFile(file), "hidden", hidden.filter((h) => h.id !== entry.id));
  }
  const list = readList(file, "projects");
  if (!list.some((p) => p.id === entry.id)) writeList(file, "projects", [...list, entry]);
  return entry;
}

/**
 * For a `.dejafix` folder that exists: registers its project folder (a removed one stays removed
 * unless `unhide`). Never throws.
 * Gives the entry, or undefined when there is nothing to register.
 */
export function registerIfProject(projectDir: string, opts: { file?: string; unhide?: boolean } = {}): ProjectEntry | undefined {
  try {
    if (basename(resolve(projectDir)) !== ROOT_NAME || !existsSync(projectDir)) return undefined;
    return registerProject(dirname(resolve(projectDir)), opts.file, opts.unhide ?? false);
  } catch {
    return undefined;
  }
}

/** Takes a project (folder path or id) off the list and hides it. Its folder is not touched. Undefined for an unknown id. */
export function removeProject(rootOrId: string, file = defaultRegistryFile()): ProjectEntry | undefined {
  const list = readList(file, "projects");
  const entry = list.find((p) => p.id === rootOrId) ?? (/[\\/]/.test(rootOrId) ? projectEntry(rootOrId) : undefined);
  if (!entry) return undefined;
  const kept = list.filter((p) => p.id !== entry.id);
  if (kept.length !== list.length) writeList(file, "projects", kept);
  const hidden = readList(hiddenFile(file), "hidden");
  if (!hidden.some((h) => h.id === entry.id)) writeList(hiddenFile(file), "hidden", [...hidden, entry]);
  return entry;
}

/** Registered projects whose `.dejafix` folder still exists, by name. Missing ones stay in the file. */
export function listProjects(file = defaultRegistryFile()): ProjectEntry[] {
  const hidden = new Set(readList(hiddenFile(file), "hidden").map((h) => h.id));
  return readList(file, "projects")
    .filter((p) => !hidden.has(p.id) && existsSync(join(p.root, ROOT_NAME)))
    .sort(byName);
}

/** Ids of projects removed from the list and not registered again since. */
export function hiddenProjectIds(file = defaultRegistryFile()): Set<string> {
  return new Set(readList(hiddenFile(file), "hidden").map((h) => h.id));
}

export function findProject(id: string, file = defaultRegistryFile()): ProjectEntry | undefined {
  return listProjects(file).find((p) => p.id === id);
}
