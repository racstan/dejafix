// `dejafix lookup "<error>" [--all] [--json]`: finds known fixes for an error. Reads stdin when no
// text is given and stdin is not a terminal (`npm test 2>&1 | dejafix lookup`).
// Exit codes: 0 matches found, 2 no match, 1 usage error. --all also searches proposed entries.
import { parseArgs } from "node:util";
import { type IO, defaultIO, fixForTerminal } from "./io.js";

export const LOOKUP_USAGE = `Usage: dejafix lookup "<error text>" [--all] [--json]
       <command> 2>&1 | dejafix lookup

Prints known fixes for the error, best first. --all also searches entries not yet approved.
--json prints machine-readable output. Exit code: 0 if something matched, 2 if nothing did, 1 on a usage error.`;

export async function runLookupCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({ args, allowPositionals: true, options: { all: { type: "boolean" }, json: { type: "boolean" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${LOOKUP_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(LOOKUP_USAGE);
    return 0;
  }
  let text = v.positionals.join(" ").trim();
  if (!text) text = (await io.readStdin()).trim();
  if (!text) {
    io.err(LOOKUP_USAGE);
    return 1;
  }
  const matches = io.service().lookup(text, { via: "cli", includeProposed: Boolean(v.values.all) });
  if (v.values.json) {
    io.out(
      JSON.stringify(
        matches.map((m) => ({ id: m.entry.id, title: m.entry.title, scope: m.entry.scope, status: m.entry.status, score: Number(m.score.toFixed(3)), matched: m.matched, cause: m.entry.cause, fix: m.entry.fix })),
        null,
        2,
      ),
    );
  } else if (matches.length === 0) {
    io.out("No known fix found.");
  } else {
    for (const { entry: e, score } of matches) {
      io.out(`${e.title}  (${e.id}, ${e.scope}${e.status === "proposed" ? ", not yet reviewed" : ""}, score ${score.toFixed(2)})`);
      io.out(`  Cause: ${e.cause.replace(/\s+/g, " ").trim()}`);
      io.out(`  Fix:\n${fixForTerminal(e.fix)}\n`);
    }
  }
  return matches.length ? 0 : 2;
}
