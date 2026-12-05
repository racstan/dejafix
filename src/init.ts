// Pure planning for `dejafix init`: what to create, the MCP config snippets per tool and platform,
// and how to merge the Claude Code hook into .claude/settings.json without clobbering anything.
// Nothing here touches the disk; initCommand.ts applies the plan.
import { join } from "node:path";

export type Platform = NodeJS.Platform;

export interface Launch {
  command: string;
  args: string[];
}

/** Windows cannot start npx directly from an MCP config; it needs cmd /c. */
export function launchFor(platform: Platform, extra: string[] = []): Launch {
  return platform === "win32"
    ? { command: "cmd", args: ["/c", "npx", "-y", "dejafix", ...extra] }
    : { command: "npx", args: ["-y", "dejafix", ...extra] };
}

export interface Snippets {
  launch: Launch;
  claudeCode: string;
  mcpJson: string;
  cursor: string;
  vscode: string;
  /** What to use on the other platform family, as a one-line reminder. */
  otherPlatformNote: string;
}

export function mcpSnippets(platform: Platform): Snippets {
  const launch = launchFor(platform);
  const server = { command: launch.command, args: launch.args };
  const mcpJson = JSON.stringify({ mcpServers: { dejafix: server } }, null, 2);
  const other = launchFor(platform === "win32" ? "linux" : "win32");
  return {
    launch,
    claudeCode: `claude mcp add dejafix -- ${launch.command} ${launch.args.join(" ")}`,
    mcpJson,
    cursor: mcpJson,
    vscode: JSON.stringify({ servers: { dejafix: { type: "stdio", ...server } } }, null, 2),
    otherPlatformNote:
      platform === "win32"
        ? `On macOS or Linux use "command": "${other.command}" with "args": ${JSON.stringify(other.args)}.`
        : `On Windows use "command": "${other.command}" with "args": ${JSON.stringify(other.args)}.`,
  };
}

export const HOOK_MARK = "dejafix hook post-bash";

export function hookCommand(platform: Platform): string {
  return platform === "win32" ? `cmd /c npx -y ${HOOK_MARK}` : `npx -y ${HOOK_MARK}`;
}

/**
 * The Claude Code events the hook runs on: PostToolUse, and PostToolUseFailure, which Claude Code
 * sends instead when the Bash tool itself reports the failure.
 */
export const HOOK_EVENTS = ["PostToolUse", "PostToolUseFailure"] as const;

/** Adds the Bash hook for each of HOOK_EVENTS to settings JSON text. Existing settings and hooks are kept; running it twice changes nothing. */
export function mergeHook(settingsText: string | undefined, platform: Platform): { text: string; changed: boolean } {
  let settings: Record<string, any> = {};
  if (settingsText?.trim()) {
    const parsed = JSON.parse(settingsText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("settings.json is not a JSON object");
    settings = parsed;
  }
  const hooks = (settings.hooks && typeof settings.hooks === "object" ? settings.hooks : (settings.hooks = {})) as Record<string, any>;
  let changed = false;
  for (const event of HOOK_EVENTS) {
    const list: any[] = Array.isArray(hooks[event]) ? hooks[event] : (hooks[event] = []);
    const present = list.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h: any) => typeof h?.command === "string" && h.command.includes(HOOK_MARK)));
    if (present) continue;
    list.push({ matcher: "Bash", hooks: [{ type: "command", command: hookCommand(platform) }] });
    changed = true;
  }
  if (!changed) return { text: settingsText ?? "", changed: false };
  return { text: `${JSON.stringify(settings, null, 2)}\n`, changed: true };
}

export type Change =
  | { kind: "root"; path: string; description: string }
  | { kind: "file"; path: string; description: string; text: string };

export interface InitInput {
  /** The folder being set up (project) — ignored for global. */
  folder: string;
  global: boolean;
  hook: boolean;
  platform: Platform;
  /** The global runbook folder and the home folder, used when global is true. */
  globalRoot: string;
  home: string;
  rootExists: boolean;
  /** Current text of the Claude settings file, if it exists. */
  settingsText?: string | undefined;
}

export interface InitPlan {
  root: string;
  changes: Change[];
  snippets: Snippets;
  hint: string;
}

export function planInit(i: InitInput): InitPlan {
  const root = i.global ? i.globalRoot : join(i.folder, ".dejafix");
  const changes: Change[] = [];
  changes.push({
    kind: "root",
    path: root,
    description: i.rootExists ? `Make sure ${root} has log/, .gitignore and README.md` : `Create ${root} (with log/, a .gitignore for log/ and a README.md)`,
  });
  if (i.hook) {
    const path = i.global ? join(i.home, ".claude", "settings.json") : join(i.folder, ".claude", "settings.json");
    const merged = mergeHook(i.settingsText, i.platform);
    if (merged.changed) changes.push({ kind: "file", path, text: merged.text, description: `Add a Bash hook (PostToolUse and PostToolUseFailure) to ${path}: ${hookCommand(i.platform)}` });
  }
  return {
    root,
    changes,
    snippets: mcpSnippets(i.platform),
    hint: 'Add your first entry with: dejafix add --title "..." --symptom "<error text>" --cause "..." --fix "..." --approve',
  };
}
