// `dejafix hook post-bash`: Claude Code's PostToolUse / PostToolUseFailure hook. Reads the hook JSON, and when a Bash
// command failed and the runbook knows the error, returns JSON that adds the fix to the agent's
// context. Defensive by design: bad input, no match or any exception means no output, never a
// failure. No version checks, so it stays fast.
import { hasErrorLines } from "./normalize.js";
import { Service } from "./service.js";

const TAIL = 4000;

function asObject(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** Returns the JSON string to print on stdout, or undefined to print nothing. */
export function runHook(rawInput: string, service: Service = new Service()): string | undefined {
  try {
    const input = asObject(JSON.parse(rawInput));
    const event = input.hook_event_name === "PostToolUseFailure" ? "PostToolUseFailure" : "PostToolUse";
    const resp = input.tool_response;
    const r = asObject(resp);
    let stdout = text(r.stdout) || (typeof resp === "string" ? resp : "");
    // PostToolUseFailure carries the failure as `error` rather than a tool_response.
    const stderr = [text(r.stderr), text(input.error)].filter(Boolean).join("\n");
    if (!stdout && !stderr && typeof r.output === "string") stdout = r.output;
    const code = [r.exit_code, r.exitCode, r.returncode, r.code, r.status].find((c) => typeof c === "number") as number | undefined;
    const failed = (code !== undefined && code !== 0) || r.is_error === true || r.interrupted === true || event === "PostToolUseFailure" || (stderr.trim() !== "" && hasErrorLines(stderr));
    if (!failed) return undefined;
    const query = `${stderr}\n${stdout.slice(-TAIL)}`.trim().slice(-TAIL * 2);
    if (!query) return undefined;
    const matches = service.lookup(query, { via: "hook", limit: 3 });
    if (matches.length === 0) return undefined;
    const lines = ["dejafix found a known fix:"];
    for (const { entry: e } of matches) {
      lines.push(`- ${e.title} (id: ${e.id}${e.scope === "global" ? ", scope: global" : ""})`, `  Fix: ${e.fix.trim().replace(/\n/g, "\n  ")}`);
    }
    lines.push('If a fix works, call the dejafix record_use tool with its id.');
    return JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: lines.join("\n") } });
  } catch {
    return undefined;
  }
}
