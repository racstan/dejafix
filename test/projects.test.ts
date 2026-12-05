import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { findRunningDashboard } from "../src/dashboardCommand.js";
import { type Dashboard, startDashboard } from "../src/dashboard/http.js";
import { dashboardToken } from "../src/dashboard/respond.js";
import { registerProject } from "../src/registry.js";
import { Service } from "../src/service.js";
import { Store } from "../src/store.js";

let tmp: string;
let registry: string;
let dash: Dashboard | undefined;
let base: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "dejafix multi "));
  registry = join(tmp, "projects.json");
});
afterEach(async () => {
  await dash?.close();
  dash = undefined;
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const global = () => join(tmp, "global");
const project = (name: string) => {
  const root = join(tmp, name);
  mkdirSync(join(root, ".dejafix"), { recursive: true });
  return { root, svc: new Service(new Store({ projectDir: join(root, ".dejafix"), globalDir: global() })) };
};
const entry = (title: string, symptom: string) => ({ title, symptoms: [symptom], cause: "Because.", fix: "Do the thing." });

async function start(main: Service) {
  dash = await startDashboard({ service: main, port: 0, uiDir: join(tmp, "ui"), registryFile: registry, registryPollMs: 50 });
  base = `http://127.0.0.1:${dash.port}`;
}
const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, body: (await r.json()) as any };
};
const post = async (path: string, kind: string, body: unknown) => {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-dejafix": kind, "x-dejafix-token": dashboardToken, origin: base },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
};

describe("many projects, one dashboard", () => {
  it("routes ?project=<id> to that project's runbook and defaults to the starting one", async () => {
    const a = project("alpha");
    const b = project("beta");
    a.svc.add({ ...entry("Alpha problem", "alpha error text"), status: "approved" });
    b.svc.add({ ...entry("Beta problem", "beta error text"), status: "approved" });
    b.svc.add({ ...entry("Module lodash missing", "Cannot find module lodash"), status: "proposed" });
    const ea = registerProject(a.root, registry);
    const eb = registerProject(b.root, registry);
    await start(a.svc);

    const titles = async (q: string) => ((await get(`/api/entries?scope=project${q}`)).body.entries as any[]).map((e) => e.title).sort();
    expect(await titles("")).toEqual(["Alpha problem"]);
    expect(await titles(`&project=${ea.id}`)).toEqual(["Alpha problem"]);
    expect(await titles(`&project=${eb.id}`)).toEqual(["Beta problem", "Module lodash missing"]);
    expect((await get(`/api/summary?project=${eb.id}&scope=project`)).body.counts).toMatchObject({ approved: 1, proposed: 1 });
    expect((await get("/api/info")).body).toMatchObject({ app: "dejafix", projectId: ea.id });
    expect((await get(`/api/info?project=${eb.id}`)).body.projectId).toBe(eb.id);
  });

  it("answers 404 for an unknown project", async () => {
    await start(project("alpha").svc);
    const r = await get("/api/summary?project=nope-abc123");
    expect(r.status).toBe(404);
    expect(r.body.error).toMatch(/^No project/);
  });

  it("lists projects with counts, the current one and the global runbook", async () => {
    const a = project("alpha");
    const b = project("beta");
    a.svc.add({ ...entry("Alpha problem", "alpha error text"), status: "approved" });
    b.svc.add({ ...entry("Beta problem", "beta error text"), status: "proposed" });
    a.svc.add({ ...entry("Shared problem", "shared error text"), status: "approved", scope: "global" });
    const ea = registerProject(a.root, registry);
    const eb = registerProject(b.root, registry);
    await start(a.svc);
    const { status, body } = await get("/api/projects");
    expect(status).toBe(200);
    expect(body.projects).toEqual([
      { ...ea, counts: { approved: 1, proposed: 0, retired: 0, stale: expect.any(Number) }, current: true },
      { ...eb, counts: { approved: 0, proposed: 1, retired: 0, stale: expect.any(Number) }, current: false },
    ]);
    expect(body.global.root).toBe(global());
    expect(body.global.counts).toMatchObject({ approved: 1, proposed: 0, retired: 0 });
  });

  it("picks up a project registered after the start", async () => {
    const a = project("alpha");
    registerProject(a.root, registry);
    await start(a.svc);
    const b = project("beta");
    expect((await get("/api/projects")).body.projects).toHaveLength(1);
    const eb = registerProject(b.root, registry);
    expect((await get("/api/projects")).body.projects.map((p: any) => p.id)).toContain(eb.id);
    expect((await get(`/api/summary?project=${eb.id}`)).status).toBe(200);
  });

  it("removes a project from the list, with the same security checks as other POSTs", async () => {
    const a = project("alpha");
    const b = project("beta");
    registerProject(a.root, registry);
    const eb = registerProject(b.root, registry);
    await start(a.svc);
    const noToken = await fetch(`${base}/api/projects/remove`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: eb.id }) });
    expect(noToken.status).toBe(403);
    expect((await post("/api/projects/remove", "remove", { id: "nope-000000" })).status).toBe(404);
    expect((await post("/api/projects/remove", "remove", { id: eb.id })).status).toBe(200);
    expect((await get("/api/projects")).body.projects.map((p: any) => p.name)).toEqual(["alpha"]);
    expect((await get(`/api/summary?project=${eb.id}`)).status).toBe(404);
  });

  it("starts outside a project on the first registered one", async () => {
    const b = project("beta");
    b.svc.add({ ...entry("Beta problem", "beta error text"), status: "approved" });
    const eb = registerProject(b.root, registry);
    const outside = new Service(new Store({ projectDir: join(tmp, "nowhere", ".dejafix"), globalDir: global() }));
    await start(outside);
    expect((await get("/api/info")).body.projectId).toBe(eb.id);
    expect(((await get("/api/entries?scope=project")).body.entries as any[]).map((e) => e.title)).toEqual(["Beta problem"]);
  });

  it("tells open pages which project changed", async () => {
    const a = project("alpha");
    const b = project("beta");
    registerProject(a.root, registry);
    const eb = registerProject(b.root, registry);
    await start(a.svc);
    const ctl = new AbortController();
    const res = await fetch(`${base}/api/events`, { signal: ctl.signal });
    const reader = res.body!.getReader();
    const seen = async (pred: (t: string) => boolean) => {
      let text = "";
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const { value } = await reader.read();
        text += new TextDecoder().decode(value);
        if (pred(text)) return text;
      }
      return text;
    };
    await seen((t) => t.includes("hello"));
    await new Promise((r) => setTimeout(r, 300)); // the watchers' first look
    b.svc.add({ ...entry("Beta problem", "beta error text"), status: "approved" });
    const text = await seen((t) => t.includes(`"project":"${eb.id}"`));
    ctl.abort();
    expect(text).toContain(`"scope":"project","project":"${eb.id}"`);
  });
});

describe("reusing a running dashboard", () => {
  it("finds a dejafix dashboard on its port", async () => {
    await start(project("alpha").svc);
    const found = await findRunningDashboard(dash!.port);
    expect(found).toMatchObject({ port: dash!.port, url: `http://localhost:${dash!.port}/` });
    expect(found?.version).toEqual(expect.any(String));
  });

  it("does not mistake another app for dejafix", async () => {
    const other = createServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ app: "progressor" }));
    });
    await new Promise<void>((r) => other.listen(0, "127.0.0.1", r));
    const plain = createServer((_req, res) => res.end("hello"));
    await new Promise<void>((r) => plain.listen(0, "127.0.0.1", r));
    try {
      expect(await findRunningDashboard((other.address() as AddressInfo).port)).toBeUndefined();
      expect(await findRunningDashboard((plain.address() as AddressInfo).port)).toBeUndefined();
    } finally {
      other.close();
      plain.close();
    }
  });

  it("finds nothing on a port nobody listens on", async () => {
    const s = createServer();
    await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
    const port = (s.address() as AddressInfo).port;
    await new Promise<void>((r) => s.close(() => r()));
    expect(await findRunningDashboard(port)).toBeUndefined();
  });
});
