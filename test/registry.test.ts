import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultRegistryFile, findProject, listProjects, pathKey, projectEntry, registerIfProject, registerProject, removeProject } from "../src/registry.js";

let tmp: string;
let file: string;
const folder = (name: string, withRoot = true) => {
  const dir = join(tmp, name);
  mkdirSync(withRoot ? join(dir, ".dejafix") : dir, { recursive: true });
  return dir;
};
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "dejafix reg "));
  file = join(tmp, "reg", "projects.json");
});
afterEach(() => rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));

describe("registry", () => {
  it("builds a stable id from the folder name and path hash", () => {
    const a = projectEntry(folder("My App"));
    expect(a.id).toMatch(/^my-app-[0-9a-f]{6}$/);
    expect(a.name).toBe("My App");
    expect(projectEntry(a.root).id).toBe(a.id);
    expect(projectEntry(folder("other")).id).not.toBe(a.id);
  });

  it("compares paths without case on Windows only", () => {
    expect(pathKey("/A/b") === pathKey("/a/B")).toBe(process.platform === "win32");
  });

  it("registers idempotently and lists by name", () => {
    const b = folder("beta");
    const a = folder("alpha");
    expect(registerProject(b, file)).toEqual(registerProject(b, file));
    registerProject(a, file);
    expect(listProjects(file).map((p) => p.name)).toEqual(["alpha", "beta"]);
  });

  it("drops folders without .dejafix from the list but not from the file", () => {
    const a = folder("alpha");
    registerProject(a, file);
    rmSync(join(a, ".dejafix"), { recursive: true });
    expect(listProjects(file)).toEqual([]);
    expect(readFileSync(file, "utf8")).toContain("alpha");
    mkdirSync(join(a, ".dejafix"));
    expect(listProjects(file)).toHaveLength(1);
  });

  it("removes by path or id and hides until registered again", () => {
    const a = folder("alpha");
    const b = folder("beta");
    const ea = registerProject(a, file);
    registerProject(b, file);
    expect(removeProject(ea.id, file)).toEqual(ea);
    expect(removeProject(b, file)?.name).toBe("beta");
    expect(listProjects(file)).toEqual([]);
    expect(findProject(ea.id, file)).toBeUndefined();
    registerProject(a, file);
    expect(findProject(ea.id, file)).toEqual(ea);
    expect(removeProject("nope-123456", file)).toBeUndefined();
  });

  it("treats a missing or broken file as empty", () => {
    expect(listProjects(file)).toEqual([]);
    mkdirSync(join(tmp, "reg"));
    writeFileSync(file, "{ not json");
    expect(listProjects(file)).toEqual([]);
    expect(registerProject(folder("alpha"), file).name).toBe("alpha");
    expect(listProjects(file)).toHaveLength(1);
  });

  it("writes atomically (no temp files left)", () => {
    registerProject(folder("alpha"), file);
    expect(readdirSync(join(tmp, "reg")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("registerIfProject needs an existing .dejafix and never throws", () => {
    const a = folder("alpha");
    expect(registerIfProject(join(a, ".dejafix"), { file })?.root).toBe(a);
    expect(registerIfProject(join(folder("bare", false), ".dejafix"), { file })).toBeUndefined();
    expect(registerIfProject(join(a, "elsewhere"), { file })).toBeUndefined();
    // a registry path that cannot be written (its parent is a file) is swallowed
    writeFileSync(join(tmp, "blocker"), "x");
    expect(registerIfProject(join(a, ".dejafix"), { file: join(tmp, "blocker", "projects.json") })).toBeUndefined();
  });

  it("a removed project stays removed when an agent starts there, and comes back on unhide", () => {
    const a = folder("alpha");
    registerProject(a, file);
    removeProject(a, file);
    expect(registerIfProject(join(a, ".dejafix"), { file })?.root).toBe(a);
    expect(listProjects(file)).toEqual([]);
    registerIfProject(join(a, ".dejafix"), { file, unhide: true });
    expect(listProjects(file).map((p) => p.root)).toEqual([a]);
  });

  it("DEJAFIX_REGISTRY overrides the default file", () => {
    const old = process.env.DEJAFIX_REGISTRY;
    try {
      process.env.DEJAFIX_REGISTRY = file;
      expect(defaultRegistryFile()).toBe(file);
      delete process.env.DEJAFIX_REGISTRY;
      expect(defaultRegistryFile()).toBe(join(process.env.DEJAFIX_HOME!, "projects.json"));
    } finally {
      if (old === undefined) delete process.env.DEJAFIX_REGISTRY;
      else process.env.DEJAFIX_REGISTRY = old;
    }
  });
});
