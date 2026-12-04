// Tool versions and staleness. `currentVersions` asks a few well-known tools for `--version`
// (3s timeout, cached per process, failures skipped). `staleness` says whether an entry is old
// (unused for a while) or was found on a different major version of a tool than is installed now.
import { execFileSync } from "node:child_process";
import type { Entry } from "./types.js";

const KNOWN = new Set(["node", "npm", "pnpm", "yarn", "git", "python", "docker", "java", "go", "php", "composer", "cargo", "rustc", "deno", "bun"]);
const cache = new Map<string, string | null>();

function versionOf(tool: string): string | null {
  if (cache.has(tool)) return cache.get(tool)!;
  let v: string | null = null;
  try {
    const args = tool === "go" ? ["version"] : ["--version"];
    const out = execFileSync(tool, args, {
      encoding: "utf8",
      timeout: 3000,
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
      windowsHide: true,
    });
    v = /\d+(?:\.\d+)+/.exec(out)?.[0] ?? /\d+/.exec(out)?.[0] ?? null;
  } catch {
    v = null;
  }
  cache.set(tool, v);
  return v;
}

export function currentVersions(tools: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const t of tools) {
    const name = t.toLowerCase();
    if (!KNOWN.has(name)) continue;
    const v = versionOf(name);
    if (v) out[name] = v;
  }
  return out;
}

const DAY = 86_400_000;
const major = (v: string) => v.replace(/^v/, "").split(".")[0];

export function staleness(
  entry: Pick<Entry, "created" | "last_used" | "versions">,
  now: Date,
  current: Record<string, string> = {},
  staleDays = 90,
): { stale: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const since = entry.last_used ?? entry.created;
  const t = Date.parse(since);
  if (Number.isFinite(t)) {
    const days = Math.floor((now.getTime() - t) / DAY);
    if (days >= staleDays) reasons.push(entry.last_used ? `unused for ${days} days` : `never used, created ${days} days ago`);
  }
  for (const [tool, was] of Object.entries(entry.versions ?? {})) {
    const cur = current[tool];
    if (cur && major(cur) !== major(was)) reasons.push(`${tool} was ${was} when found, now ${cur}`);
  }
  return { stale: reasons.length > 0, reasons };
}
