// `dejafix add`: records a known problem and its fix. With flags it runs straight through; without
// any it asks questions. It goes through the same redaction and duplicate check as the agents' tool.
import { userInfo } from "node:os";
import { parseArgs } from "node:util";
import type { NewEntry } from "../types.js";
import { type IO, defaultIO } from "./io.js";

export const ADD_USAGE = `Usage: dejafix add [--title T] [--symptom S]... [--cause C] [--fix F] [--notes N] [--tag T]...
                   [--global] [--approve] [--force]

Adds an entry. With no flags it asks for each part. --symptom and --tag can be repeated.
Entries start as "proposed" unless you give --approve. --global saves in ~/.dejafix instead of the
project. --force saves even if a similar entry exists.`;

function person(): string {
  try {
    return `person:${userInfo().username}`;
  } catch {
    return "person";
  }
}

export async function runAddCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({
      args,
      options: {
        title: { type: "string" },
        symptom: { type: "string", multiple: true },
        cause: { type: "string" },
        fix: { type: "string" },
        notes: { type: "string" },
        tag: { type: "string", multiple: true },
        global: { type: "boolean" },
        approve: { type: "boolean" },
        force: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${ADD_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(ADD_USAGE);
    return 0;
  }
  let { title, cause, fix, notes } = v.values;
  let symptoms = v.values.symptom ?? [];
  let tags = v.values.tag ?? [];
  if (!args.some((a) => a.startsWith("--") && a !== "--global" && a !== "--approve" && a !== "--force")) {
    title = (await io.ask("Title (short name of the problem): ")).trim();
    for (;;) {
      const s = (await io.ask(`Symptom ${symptoms.length + 1} (error text${symptoms.length ? ", blank to finish" : ""}): `)).trim();
      if (!s) break;
      symptoms.push(s);
    }
    cause = (await io.ask("Cause: ")).trim();
    fix = (await io.ask("Fix (exact steps or commands): ")).trim();
    notes = (await io.ask("Notes (optional): ")).trim();
    tags = (await io.ask("Tags (comma separated, optional): ")).split(",").map((t) => t.trim()).filter(Boolean);
  }
  if (!title || symptoms.length === 0 || !cause || !fix) {
    io.err(`A title, at least one symptom, a cause and a fix are required.\n\n${ADD_USAGE}`);
    return 1;
  }
  const input: NewEntry & { scope: "project" | "global"; force?: boolean } = {
    title,
    symptoms,
    cause,
    fix,
    tags,
    found_by: person(),
    status: v.values.approve ? "approved" : "proposed",
    scope: v.values.global ? "global" : "project",
  };
  if (notes) input.notes = notes;
  if (v.values.force) input.force = true;
  let r;
  try {
    r = io.service().add(input);
  } catch (e) {
    io.err((e as Error).message);
    return 1;
  }
  if (r.redactions.length) io.out(`Redacted before saving: ${r.redactions.join(", ")}`);
  if (r.refused) {
    io.err(`Not saved. ${r.refused}`);
    return 1;
  }
  if (r.duplicates) {
    io.err("Not saved: similar entries already exist:");
    for (const m of r.duplicates) io.err(`  ${m.entry.id} (${m.entry.scope}, score ${m.score.toFixed(2)}): ${m.entry.title}`);
    io.err("Use --force to save anyway.");
    return 1;
  }
  io.out(`Saved ${r.saved!.id} (${r.saved!.scope}, ${r.saved!.status}): ${r.saved!.file}`);
  return 0;
}
