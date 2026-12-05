import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runAddCommand } from "../src/commands/add.js";
import type { IO } from "../src/commands/io.js";
import { runListCommand } from "../src/commands/list.js";
import { fixForTerminal } from "../src/commands/io.js";
import { runLookupCommand } from "../src/commands/lookup.js";
import { runReviewCommand } from "../src/commands/review.js";
import { runStatsCommand } from "../src/commands/stats.js";
import { runHook } from "../src/hook.js";
import { mcpSnippets, mergeHook, planInit } from "../src/init.js";
import { runInitCommand } from "../src/initCommand.js";
import { createServer } from "../src/server.js";
import { Service } from "../src/service.js";
import { Store } from "../src/store.js";

let tmp: string;
let svc: Service;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "dejafix app "));
  svc = new Service(new Store({ projectDir: join(tmp, ".dejafix"), globalDir: join(tmp, "global") }));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const port = { title: "Port already in use", symptoms: ["EADDRINUSE: address already in use"], cause: "Another process holds the port.", fix: "npx kill-port 3000", status: "approved" as const };

function fakeIO(answers: string[] = [], stdin = ""): IO & { outs: string[]; errs: string[] } {
  const outs: string[] = [];
  const errs: string[] = [];
  return {
    outs,
    errs,
    out: (s) => void outs.push(s),
    err: (s) => void errs.push(s),
    ask: async () => answers.shift() ?? "",
    readStdin: async () => stdin,
    service: () => svc,
    cwd: tmp,
    interactive: false,
  };
}

describe("MCP server", () => {
  async function connect() {
    const server = createServer(svc);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as { text: string }[])[0]!.text, isError: Boolean(r.isError) };
    };
    return { client, call };
  }

  it("lists three tools with short descriptions", async () => {
    const { client } = await connect();
    const tools = (await client.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual(["lookup", "propose_fix", "record_use"]);
    for (const t of tools) expect((t.description ?? "").length).toBeLessThan(120);
  });

  it("lookup, propose_fix and record_use work end to end", async () => {
    svc.add(port);
    const { call } = await connect();
    const miss = await call("lookup", { error: "segfault in libfoo" });
    expect(miss.text).toMatch(/No known fix.*propose_fix/);
    const hit = await call("lookup", { error: "Error: listen EADDRINUSE: address already in use :::3000" });
    expect(hit.text).toContain("npx kill-port 3000");
    expect(hit.text).toContain('record_use with id "port-already-in-use"');

    const saved = await call("propose_fix", { title: "Missing env", symptoms: ["Error: DATABASE_URL is not set"], cause: "No .env", fix: "cp .env.example .env" });
    expect(saved.text).toMatch(/Saved as proposed.*review it in the dashboard/);
    expect(svc.store.get("project", "missing-env")?.found_by).toBe("agent:test-client");
    expect((await call("lookup", { error: "DATABASE_URL is not set" })).text).toMatch(/No known fix/);
    expect((await call("lookup", { error: "DATABASE_URL is not set", include_proposed: true })).text).toContain("cp .env.example .env");

    const dup = await call("propose_fix", { title: "Port busy", symptoms: ["listen EADDRINUSE: address already in use :::8080"], cause: "x", fix: "y" });
    expect(dup.text).toMatch(/similar entries.*record_use.*force/s);
    const refused = await call("propose_fix", { title: "Leak", symptoms: ["boom thing"], cause: "x", fix: "key Zk9xQ2LmP7vTa8RbN3sYw1HcJ6dUe4GfXo5iKt0A" });
    expect(refused.text).toMatch(/^Not saved/);
    const red = await call("propose_fix", { title: "Pw", symptoms: ["login fails weirdly"], cause: "x", fix: "set password=hunter22" });
    expect(red.text).toContain("Redacted before saving: password");

    const used = await call("record_use", { id: "port-already-in-use", note: "worked" });
    expect(used.text).toMatch(/worked/);
    expect(svc.store.get("project", "port-already-in-use")?.use_count).toBe(1);
    const bad = await call("record_use", { id: "ghost" });
    expect(bad.isError).toBe(true);
  });
});

describe("init planning", () => {
  it("prints the right snippets per platform", () => {
    const win = mcpSnippets("win32");
    expect(win.claudeCode).toBe("claude mcp add dejafix -- cmd /c npx -y dejafix");
    expect(JSON.parse(win.mcpJson).mcpServers.dejafix).toEqual({ command: "cmd", args: ["/c", "npx", "-y", "dejafix"] });
    expect(JSON.parse(win.vscode).servers.dejafix).toEqual({ type: "stdio", command: "cmd", args: ["/c", "npx", "-y", "dejafix"] });
    const mac = mcpSnippets("darwin");
    expect(mac.claudeCode).toBe("claude mcp add dejafix -- npx -y dejafix");
    expect(JSON.parse(mac.cursor).mcpServers.dejafix).toEqual({ command: "npx", args: ["-y", "dejafix"] });
    expect(mac.otherPlatformNote).toContain("cmd");
    expect(win.otherPlatformNote).toContain("npx");
  });
  it("merges the hook without clobbering, and is idempotent", () => {
    const existing = JSON.stringify({ model: "x", hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "echo hi" }] }], Stop: [] } });
    const a = mergeHook(existing, "linux");
    expect(a.changed).toBe(true);
    const s = JSON.parse(a.text);
    expect(s.model).toBe("x");
    expect(s.hooks.Stop).toEqual([]);
    expect(s.hooks.PostToolUse).toHaveLength(2);
    expect(s.hooks.PostToolUse[1]).toEqual({ matcher: "Bash", hooks: [{ type: "command", command: "npx -y dejafix hook post-bash" }] });
    expect(s.hooks.PostToolUseFailure).toEqual([{ matcher: "Bash", hooks: [{ type: "command", command: "npx -y dejafix hook post-bash" }] }]);
    const b = mergeHook(a.text, "linux");
    expect(b.changed).toBe(false);
    expect(JSON.parse(mergeHook(undefined, "win32").text).hooks.PostToolUse[0].hooks[0].command).toBe("cmd /c npx -y dejafix hook post-bash");
    expect(() => mergeHook("[1]", "linux")).toThrow();
  });
  it("plans root + hook changes only when needed", () => {
    const base = { folder: join(tmp, "p"), global: false, hook: true, platform: "linux" as const, globalRoot: join(tmp, "g"), home: join(tmp, "h"), rootExists: false };
    const plan = planInit(base);
    expect(plan.changes.map((c) => c.kind)).toEqual(["root", "file"]);
    expect(planInit({ ...base, hook: false }).changes).toHaveLength(1);
    const again = planInit({ ...base, settingsText: (plan.changes[1] as { text: string }).text });
    expect(again.changes).toHaveLength(1);
    expect(planInit({ ...base, global: true }).root).toBe(base.globalRoot);
  });
  it("init --yes creates the folder and the hook; a 'no' changes nothing", async () => {
    const io = fakeIO();
    expect(await runInitCommand(["--yes", "--hook"], io, "linux")).toBe(0);
    expect(readFileSync(join(tmp, ".dejafix", ".gitignore"), "utf8")).toBe("log/\n");
    expect(JSON.parse(readFileSync(join(tmp, ".claude", "settings.json"), "utf8")).hooks.PostToolUseFailure).toHaveLength(1);
    expect(io.outs.join("\n")).toContain("claude mcp add dejafix -- npx -y dejafix");
    const other = join(tmp, "other");
    mkdirSync(other);
    const io2 = fakeIO(["n"]);
    expect(await runInitCommand([other], io2)).toBe(1);
    expect(existsSync(join(other, ".dejafix"))).toBe(false);
  });
});

describe("hook", () => {
  const failing = (stderr: string, extra = {}) => JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm start" }, tool_response: { stdout: "", stderr, ...extra } });
  beforeEach(() => void svc.add(port));

  it("adds context for a failing command with a match", () => {
    const out = runHook(failing("Error: listen EADDRINUSE: address already in use :::3000", { exit_code: 1 }), svc);
    const j = JSON.parse(out!);
    expect(j.hookSpecificOutput.hookEventName).toBe("PostToolUse");
    expect(j.hookSpecificOutput.additionalContext).toContain("npx kill-port 3000");
    expect(j.hookSpecificOutput.additionalContext).toContain("port-already-in-use");
  });
  it("answers a PostToolUseFailure event from its error text", () => {
    const input = JSON.stringify({ hook_event_name: "PostToolUseFailure", tool_name: "Bash", tool_input: { command: "npm start" }, error: "Exit code 1\nError: listen EADDRINUSE: address already in use :::3000" });
    const j = JSON.parse(runHook(input, svc)!);
    expect(j.hookSpecificOutput.hookEventName).toBe("PostToolUseFailure");
    expect(j.hookSpecificOutput.additionalContext).toContain("npx kill-port 3000");
  });
  it("works from stderr alone when there is no exit code", () => {
    expect(runHook(failing("Error: listen EADDRINUSE: address already in use :::3000"), svc)).toBeTruthy();
  });
  it("prints nothing for success, no match, or garbage", () => {
    expect(runHook(JSON.stringify({ tool_response: { stdout: "all good", stderr: "", exit_code: 0 } }), svc)).toBeUndefined();
    expect(runHook(failing("EADDRINUSE: address already in use", { exit_code: 0, stderr: "" }), svc)).toBeUndefined();
    expect(runHook(failing("Error: something nobody has seen", { exit_code: 1 }), svc)).toBeUndefined();
    for (const g of ["", "not json", "null", "[]", '{"tool_response": 5}', '{"tool_response": {"stderr": {"a":1}}}']) {
      expect(runHook(g, svc)).toBeUndefined();
    }
  });
  it("logs the lookup as via hook", () => {
    runHook(failing("Error: listen EADDRINUSE: address already in use :::3000", { exit_code: 1 }), svc);
    expect(svc.store.readLookups("project")[0]?.via).toBe("hook");
  });
});

describe("CLI commands", () => {
  it("shows a fix's code blocks without the ``` fences", async () => {
    const fix = "Find the port, then stop it.\n\nmacOS / Linux:\n```sh\nlsof -i :3000\nkill <PID>\n```\n\n\nWindows:\n~~~powershell\nStop-Process -Id <PID>\n~~~\n";
    expect(fixForTerminal(fix)).toBe(
      ["    Find the port, then stop it.", "", "    macOS / Linux:", "      lsof -i :3000", "      kill <PID>", "", "    Windows:", "      Stop-Process -Id <PID>"].join("\n"),
    );
    await runAddCommand(["--title", "Port busy", "--symptom", "EADDRINUSE: address already in use", "--cause", "c", "--fix", fix, "--approve"], fakeIO());
    const l = fakeIO();
    expect(await runLookupCommand(["EADDRINUSE: address already in use"], l)).toBe(0);
    expect(l.outs.join("\n")).toContain("      lsof -i :3000");
    expect(l.outs.join("\n")).not.toContain("```");
  });

  it("add with flags, then lookup (exit 0), list, stats", async () => {
    const io = fakeIO();
    expect(await runAddCommand(["--title", "Port busy", "--symptom", "EADDRINUSE: address already in use", "--cause", "c", "--fix", "kill it", "--tag", "os:any", "--approve"], io)).toBe(0);
    expect(io.outs[0]).toMatch(/Saved port-busy \(project, approved\)/);
    const l = fakeIO();
    expect(await runLookupCommand(["Error: listen EADDRINUSE: address already in use :::3000"], l)).toBe(0);
    expect(l.outs.join("\n")).toContain("kill it");
    const lj = fakeIO();
    await runLookupCommand(["--json", "EADDRINUSE: address already in use"], lj);
    expect(JSON.parse(lj.outs[0]!)[0]).toMatchObject({ id: "port-busy", scope: "project" });
    const ls = fakeIO();
    await runListCommand([], ls);
    expect(ls.outs[0]).toContain("port-busy");
    const st = fakeIO();
    await runStatsCommand(["--json"], st);
    expect(JSON.parse(st.outs[0]!).scopes.project.approved).toBe(1);
    const stt = fakeIO();
    await runStatsCommand([], stt);
    expect(stt.outs.join("\n")).toContain("project: 1 entries");
  });
  it("lookup reads stdin, exits 2 with no match, 1 with no input", async () => {
    svc.add(port);
    expect(await runLookupCommand([], fakeIO([], "npm ERR!\nError: listen EADDRINUSE: address already in use :::3000\n"))).toBe(0);
    expect(await runLookupCommand(["nothing like it at all"], fakeIO())).toBe(2);
    expect(await runLookupCommand([], fakeIO())).toBe(1);
    expect(await runLookupCommand(["--bogus"], fakeIO())).toBe(1);
  });
  it("lookup hides proposed unless --all", async () => {
    svc.propose({ title: "Proposed one", symptoms: ["weird flux capacitor failure"], cause: "c", fix: "f" });
    expect(await runLookupCommand(["weird flux capacitor failure"], fakeIO())).toBe(2);
    expect(await runLookupCommand(["--all", "weird flux capacitor failure"], fakeIO())).toBe(0);
  });
  it("add interactively, and refuses secrets", async () => {
    const io = fakeIO(["Interactive one", "first symptom text", "second symptom", "", "the cause", "the fix", "", "a, b"]);
    expect(await runAddCommand([], io)).toBe(0);
    expect(svc.store.get("project", "interactive-one")).toMatchObject({ symptoms: ["first symptom text", "second symptom"], tags: ["a", "b"], status: "proposed" });
    const bad = fakeIO();
    expect(await runAddCommand(["--title", "T", "--symptom", "s s s", "--cause", "c", "--fix", "key Zk9xQ2LmP7vTa8RbN3sYw1HcJ6dUe4GfXo5iKt0A"], bad)).toBe(1);
    expect(bad.errs.join("")).toMatch(/Not saved/);
    expect(await runAddCommand(["--title", "only title"], fakeIO())).toBe(1);
  });
  it("review approves, rejects, skips", async () => {
    for (const [t, s] of [["One", "disk quota exceeded on volume"], ["Two", "segmentation fault in renderer"], ["Three", "certificate has expired for upstream"]] as const) svc.propose({ title: t, symptoms: [s], cause: "c", fix: "f" });
    const list = fakeIO();
    await runReviewCommand(["--list"], list);
    expect(list.outs).toHaveLength(3);
    expect(await runReviewCommand([], fakeIO(["a", "r", "s"]))).toBe(0);
    expect(svc.store.get("project", "one")?.status).toBe("approved");
    expect(svc.store.get("project", "three")?.status).toBe("retired");
    expect(svc.store.get("project", "two")?.status).toBe("proposed");
    const none = fakeIO();
    await runReviewCommand([], none);
    expect(none.outs.join("\n")).toContain("Approved 0");
  });
});
