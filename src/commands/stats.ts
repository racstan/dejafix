// `dejafix stats [--json]`: how the runbook is doing.
import { parseArgs } from "node:util";
import { type IO, defaultIO } from "./io.js";

export const STATS_USAGE = "Usage: dejafix stats [--json]\n\nCounts, most used entries, this week's lookups, top problems and lookups nothing matched.";

export async function runStatsCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({ args, options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${STATS_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(STATS_USAGE);
    return 0;
  }
  const s = io.service().stats();
  if (v.values.json) {
    io.out(JSON.stringify(s, null, 2));
    return 0;
  }
  for (const sc of ["project", "global"] as const) {
    const c = s.scopes[sc];
    io.out(`${sc}: ${c.total} entries (${c.approved} approved, ${c.proposed} proposed, ${c.retired} retired)`);
  }
  io.out(`stale: ${s.stale}`);
  io.out(`lookups this week: ${s.lookupsThisWeek}`);
  const block = (title: string, rows: string[]) => {
    if (rows.length) io.out(`\n${title}\n${rows.map((r) => `  ${r}`).join("\n")}`);
  };
  block("most used:", s.mostUsed.map((m) => `${m.use_count}x  ${m.id}  ${m.title}`));
  block("top problems this week:", s.topProblems.map((p) => `${p.count}x  ${p.query}${p.results.length ? `  -> ${p.results.join(", ")}` : ""}`));
  block("no match this week (worth adding):", s.unmatched.map((p) => `${p.count}x  ${p.query}`));
  for (const p of s.problems) io.err(`Skipped ${p.file}: ${p.error}`);
  return 0;
}
