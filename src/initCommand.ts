// `dejafix init [folder] [--global] [--hook] [--yes]`: shows what it will change, asks once, does it,
// then prints the MCP config for Claude Code, Cursor and VS Code.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { type IO, defaultIO } from "./commands/io.js";
import { type Change, planInit } from "./init.js";
import { registerIfProject } from "./registry.js";
import { ensureRoot, globalRoot } from "./store.js";

export const INIT_USAGE = `Usage: dejafix init [folder] [--global] [--hook] [--yes]

Sets up a runbook: creates .dejafix/ in the folder (default: the current one) with a log/ folder
that git ignores, then prints the MCP config to paste into Claude Code, Cursor or VS Code.
--global sets up ~/.dejafix (or $DEJAFIX_HOME), shared by all your projects, instead.
--hook also adds a Claude Code hook (.claude/settings.json, merged, never overwritten) that looks up
failed shell commands for you. It lists the changes and asks once; --yes skips the question.`;

export function applyChange(c: Change): void {
  if (c.kind === "root") ensureRoot(c.path);
  else {
    mkdirSync(dirname(c.path), { recursive: true });
    writeFileSync(c.path, c.text);
  }
}

export async function runInitCommand(args: string[], io: IO = defaultIO(), platform: NodeJS.Platform = process.platform): Promise<number> {
  let v;
  try {
    v = parseArgs({ args, allowPositionals: true, options: { global: { type: "boolean" }, hook: { type: "boolean" }, yes: { type: "boolean", short: "y" }, help: { type: "boolean", short: "h" } } });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${INIT_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(INIT_USAGE);
    return 0;
  }
  const folder = resolve(io.cwd, v.positionals[0] ?? ".");
  const global = Boolean(v.values.global);
  const root = global ? globalRoot() : resolve(folder, ".dejafix");
  const home = homedir();
  const settingsPath = global ? resolve(home, ".claude", "settings.json") : resolve(folder, ".claude", "settings.json");
  let settingsText: string | undefined;
  try {
    settingsText = readFileSync(settingsPath, "utf8");
  } catch {
    settingsText = undefined;
  }
  let plan;
  try {
    plan = planInit({ folder, global, hook: Boolean(v.values.hook), platform, globalRoot: globalRoot(), home, rootExists: existsSync(root), settingsText });
  } catch (e) {
    io.err(`Cannot change ${settingsPath}: ${(e as Error).message}`);
    return 1;
  }
  io.out("dejafix init will:");
  for (const c of plan.changes) io.out(`  - ${c.description}`);
  if (!v.values.yes) {
    const a = (await io.ask("Go ahead? [y/N] ")).trim().toLowerCase();
    if (a !== "y" && a !== "yes") {
      io.out("Nothing changed.");
      return 1;
    }
  }
  for (const c of plan.changes) applyChange(c);
  if (!global) registerIfProject(root, { unhide: true }); // so the one dashboard lists this project
  io.out("\nDone. Now connect your AI tool to dejafix:\n");
  const s = plan.snippets;
  io.out(`Claude Code:\n  ${s.claudeCode}\n  or put this in .mcp.json:\n${indent(s.mcpJson)}\n`);
  io.out(`Cursor (.cursor/mcp.json):\n${indent(s.cursor)}\n`);
  io.out(`VS Code (.vscode/mcp.json):\n${indent(s.vscode)}\n`);
  io.out(`${s.otherPlatformNote}\n`);
  io.out(plan.hint);
  return 0;
}

const indent = (t: string) => t.replace(/^/gm, "  ");
