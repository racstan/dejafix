import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Service } from "../src/service.js";
import { Store, ensureRoot, globalRoot, projectRoot } from "../src/store.js";

let tmp: string;
let store: Store;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "dejafix store ")); // a space in the path, like many Windows paths
  store = new Store({ projectDir: join(tmp, "proj", ".dejafix"), globalDir: join(tmp, "global") });
});
afterEach(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

const n = (title: string, extra = {}) => ({ title, symptoms: [`${title} boom`], cause: "c", fix: "f", ...extra });

describe("roots", () => {
  it("finds .dejafix walking up, else .git, else cwd", () => {
    const a = join(tmp, "a");
    mkdirSync(join(a, ".dejafix"), { recursive: true });
    mkdirSync(join(a, "b", "c"), { recursive: true });
    expect(projectRoot(join(a, "b", "c"))).toBe(join(a, ".dejafix"));
    const g = join(tmp, "g");
    mkdirSync(join(g, ".git"), { recursive: true });
    mkdirSync(join(g, "sub"), { recursive: true });
    expect(projectRoot(join(g, "sub"))).toBe(join(g, ".dejafix"));
    const bare = join(tmp, "bare");
    mkdirSync(bare);
    expect(projectRoot(bare)).toBe(join(bare, ".dejafix"));
  });
  it("global root comes from DEJAFIX_HOME", () => {
    expect(globalRoot()).toBe(process.env.DEJAFIX_HOME);
  });
  it("ensureRoot makes log/, .gitignore and README", () => {
    ensureRoot(store.projectDir);
    expect(readFileSync(join(store.projectDir, ".gitignore"), "utf8")).toBe("log/\n");
    expect(existsSync(join(store.projectDir, "README.md"))).toBe(true);
    expect(existsSync(join(store.projectDir, "log"))).toBe(true);
  });
});

describe("Store", () => {
  it("treats a missing dir as empty and creates nothing on read", () => {
    expect(store.list("all")).toEqual([]);
    expect(existsSync(store.projectDir)).toBe(false);
    expect(store.get("global", "nope")).toBeUndefined();
  });
  it("creates with defaults and unique ids", () => {
    const a = store.create("project", n("Port busy"));
    const b = store.create("project", n("Port busy"));
    const c = store.create("project", n("Port busy"));
    expect([a.id, b.id, c.id]).toEqual(["port-busy", "port-busy-2", "port-busy-3"]);
    expect(a).toMatchObject({ status: "proposed", found_by: "unknown", use_count: 0, last_used: null, scope: "project" });
    expect(readdirSync(store.projectDir).sort()).toContain("port-busy-2.md");
    expect(readdirSync(store.projectDir).some((f) => f.endsWith(".tmp"))).toBe(false);
  });
  it("lists with filters, skipping README and collecting problems", () => {
    store.create("project", n("A", { status: "approved", tags: ["x"] }));
    store.create("project", n("B"));
    store.create("global", n("G", { status: "approved" }));
    writeFileSync(join(store.projectDir, "broken.md"), "no frontmatter");
    expect(store.list("project").map((e) => e.id).sort()).toEqual(["a", "b"]);
    expect(store.problems).toHaveLength(1);
    expect(store.list("all")).toHaveLength(3);
    expect(store.list("project", { status: "approved" }).map((e) => e.id)).toEqual(["a"]);
    expect(store.list("all", { tag: "x" })).toHaveLength(1);
  });
  it("updates and sets status", () => {
    const e = store.create("project", n("A"));
    store.update("project", e.id, { fix: "new fix", tags: ["t"], versions: { node: "22.0.0" } });
    store.setStatus("project", e.id, "approved");
    expect(store.get("project", e.id)).toMatchObject({ fix: "new fix", tags: ["t"], status: "approved", versions: { node: "22.0.0" } });
    expect(() => store.update("project", "ghost", {})).toThrow(/No project entry/);
  });
  it("records uses and logs both outcomes", () => {
    const e = store.create("project", n("A"));
    store.recordUse("project", e.id, { worked: true, by: "agent:x", note: "yes" });
    store.recordUse("project", e.id, { worked: false });
    const got = store.get("project", e.id)!;
    expect(got.use_count).toBe(1);
    expect(got.last_used).not.toBeNull();
    const uses = store.readUses("project", e.id);
    expect(uses.map((u) => u.worked)).toEqual([true, false]);
    expect(uses[0]).toMatchObject({ by: "agent:x", note: "yes" });
    expect(store.readUses("project", "other")).toEqual([]);
  });
  it("logs lookups and filters by age", () => {
    ensureRoot(store.projectDir);
    store.logLookup("project", { at: new Date().toISOString(), query: "q", results: ["a"], via: "cli" });
    store.logLookup("project", { at: "2020-01-01T00:00:00Z", query: "old", results: [], via: "cli" });
    expect(store.readLookups("project")).toHaveLength(2);
    expect(store.readLookups("project", 7).map((l) => l.query)).toEqual(["q"]);
    expect(store.readLookups("global")).toEqual([]);
  });
  it("does not create a root just to log", () => {
    store.logLookup("global", { at: new Date().toISOString(), query: "q", results: [], via: "cli" });
    expect(existsSync(store.globalDir)).toBe(false);
  });
  it("merges entries", () => {
    const t = store.create("project", n("Target", { tags: ["a"], status: "approved" }));
    const f = store.create("global", n("Source", { tags: ["b"], notes: "src note", status: "approved" }));
    store.recordUse("project", t.id, { worked: true });
    store.recordUse("global", f.id, { worked: true });
    store.recordUse("global", f.id, { worked: true });
    const merged = store.merge("project", t.id, "global", f.id);
    expect(merged.symptoms).toEqual(["Target boom", "Source boom"]);
    expect(merged.tags).toEqual(["a", "b"]);
    expect(merged.use_count).toBe(3);
    expect(merged.notes).toBe(`Merged from ${f.id}:\n\nsrc note`);
    expect(store.get("global", f.id)).toMatchObject({ status: "retired", merged_into: t.id });
    expect(() => store.merge("project", t.id, "project", t.id)).toThrow();
  });
});

describe("Service", () => {
  const input = { title: "Port in use", symptoms: ["EADDRINUSE: address already in use"], cause: "c", fix: "kill it" };

  it("propose saves as proposed; lookup hides proposed unless asked", () => {
    const svc = new Service(store);
    const r = svc.propose(input);
    expect(r.saved?.status).toBe("proposed");
    expect(svc.lookup("Error: listen EADDRINUSE: address already in use :::3000", { via: "cli" })).toEqual([]);
    expect(svc.lookup("Error: listen EADDRINUSE: address already in use :::3000", { via: "cli", includeProposed: true })).toHaveLength(1);
  });
  it("refused proposals write nothing", () => {
    const svc = new Service(store);
    const r = svc.propose({ ...input, fix: "use Zk9xQ2LmP7vTa8RbN3sYw1HcJ6dUe4GfXo5iKt0A as key" });
    expect(r.refused).toBeTruthy();
    expect(r.saved).toBeUndefined();
    expect(existsSync(store.projectDir)).toBe(false);
  });
  it("redacts what it saves and reports kinds", () => {
    const svc = new Service(store);
    const r = svc.propose({ ...input, fix: "set password=hunter22 then ask bob@example.com" });
    expect(r.redactions.sort()).toEqual(["email", "password"]);
    expect(r.saved?.fix).not.toContain("hunter22");
  });
  it("duplicates are not written unless forced", () => {
    const svc = new Service(store);
    svc.propose(input);
    const again = svc.propose({ ...input, title: "Port busy again" });
    expect(again.saved).toBeUndefined();
    expect(again.duplicates?.[0]?.entry.id).toBe("port-in-use");
    expect(store.list("project")).toHaveLength(1);
    expect(svc.propose({ ...input, title: "Port busy again", force: true }).saved).toBeDefined();
    expect(store.list("project")).toHaveLength(2);
  });
  it("logs redacted lookups only in roots with entries, and builds stats", () => {
    const svc = new Service(store);
    svc.add({ ...input, status: "approved" });
    svc.lookup("EADDRINUSE: address already in use :::3000 token=abcdef123456", { via: "mcp" });
    svc.lookup("EADDRINUSE: address already in use :::3000 token=abcdef123456", { via: "mcp" });
    svc.lookup("something nobody has seen", { via: "mcp" });
    expect(store.readLookups("global")).toEqual([]);
    const logged = store.readLookups("project");
    expect(logged).toHaveLength(3);
    expect(logged[0]!.query).not.toContain("abcdef123456");
    expect(logged[0]!.results).toEqual(["port-in-use"]);
    svc.recordUse("port-in-use", { by: "agent" });
    const s = svc.stats();
    expect(s.scopes.project).toMatchObject({ approved: 1, total: 1 });
    expect(s.lookupsThisWeek).toBe(3);
    expect(s.topProblems[0]!.count).toBe(2);
    expect(s.topEntries[0]).toEqual({ id: "port-in-use", count: 2 });
    expect(s.unmatched[0]!.query).toBe("something nobody has seen");
    expect(s.mostUsed[0]).toMatchObject({ id: "port-in-use", use_count: 1 });
  });
  it("recordUse errors on unknown id", () => {
    expect(() => new Service(store).recordUse("nope")).toThrow(/No entry/);
  });
});
