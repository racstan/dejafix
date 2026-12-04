// `dejafix list [--status s] [--global] [--json]`: one line per entry.
import { parseArgs } from "node:util";
import type { EntryStatus } from "../types.js";
import { type IO, defaultIO } from "./io.js";

export const LIST_USAGE = `Usage: dejafix list [--status proposed|approved|retired] [--global] [--json]

Lists entries from the project and global runbooks; --global lists only the global one.`;

export async function runListCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({ args, options: { status: { type: "string" }, global: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${LIST_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(LIST_USAGE);
    return 0;
  }
  const status = v.values.status as EntryStatus | undefined;
  if (status && !["proposed", "approved", "retired"].includes(status)) {
    io.err(`Unknown status "${status}".\n\n${LIST_USAGE}`);
    return 1;
  }
  const store = io.service().store;
  const entries = store.list(v.values.global ? "global" : "all", status ? { status } : {});
  for (const p of store.problems) io.err(`Skipped ${p.file}: ${p.error}`);
  if (v.values.json) {
    io.out(JSON.stringify(entries.map(({ file: _f, ...e }) => e), null, 2));
    return 0;
  }
  if (entries.length === 0) io.out("No entries.");
  for (const e of entries) io.out(`${e.id}  [${e.scope}, ${e.status}, used ${e.use_count}x]  ${e.title}`);
  return 0;
}
