// `dejafix review [--list]`: goes through proposed entries one by one: approve, reject (= retire),
// skip or quit. --list only shows them.
import { parseArgs } from "node:util";
import type { StoredEntry } from "../types.js";
import { type IO, defaultIO, fixForTerminal } from "./io.js";

export const REVIEW_USAGE = `Usage: dejafix review [--list]

Shows each proposed entry and asks: [a]pprove, [r]eject (retire), [s]kip, [q]uit.
--list only lists them.`;

function show(e: StoredEntry, io: IO): void {
  io.out(`\n${e.title}  (${e.id}, ${e.scope}, found by ${e.found_by})`);
  io.out("  Symptoms:");
  for (const s of e.symptoms) io.out(`    - ${s}`);
  io.out(`  Cause: ${e.cause.replace(/\s+/g, " ").trim()}`);
  io.out(`  Fix:\n${fixForTerminal(e.fix)}`);
}

export async function runReviewCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({ args, options: { list: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${REVIEW_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(REVIEW_USAGE);
    return 0;
  }
  const svc = io.service();
  const proposed = svc.store.list("all", { status: "proposed" });
  if (proposed.length === 0) {
    io.out("Nothing to review.");
    return 0;
  }
  if (v.values.list) {
    for (const e of proposed) io.out(`${e.id}  (${e.scope}, ${e.found_by})  ${e.title}`);
    return 0;
  }
  let approved = 0;
  let rejected = 0;
  for (const e of proposed) {
    show(e, io);
    for (;;) {
      const a = (await io.ask("[a]pprove / [r]eject / [s]kip / [q]uit: ")).trim().toLowerCase();
      if (a === "a" || a === "approve") {
        svc.store.setStatus(e.scope, e.id, "approved");
        approved++;
      } else if (a === "r" || a === "reject") {
        svc.store.setStatus(e.scope, e.id, "retired");
        rejected++;
      } else if (a === "q" || a === "quit" || a === "") {
        io.out(`Approved ${approved}, rejected ${rejected}.`);
        return 0;
      } else if (a !== "s" && a !== "skip") continue;
      break;
    }
  }
  io.out(`Approved ${approved}, rejected ${rejected}.`);
  return 0;
}
