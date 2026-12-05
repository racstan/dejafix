import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Dashboard, dashboardHost, startDashboard } from "../src/dashboard/http.js";
import { dashboardToken } from "../src/dashboard/respond.js";
import { formatLookup } from "../src/server.js";
import { Service } from "../src/service.js";
import { Store } from "../src/store.js";

let tmp: string;
let svc: Service;
let dash: Dashboard | undefined;
let base: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "dejafix dash "));
  svc = new Service(new Store({ projectDir: join(tmp, ".dejafix"), globalDir: join(tmp, "global") }));
});
afterEach(async () => {
  await dash?.close();
  dash = undefined;
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

async function start(uiDir = join(tmp, "ui")) {
  dash = await startDashboard({ service: svc, port: 0, uiDir });
  base = `http://127.0.0.1:${dash.port}`;
}

const get = async (path: string) => {
  const r = await fetch(base + path);
  return { status: r.status, body: (await r.json()) as any };
};
const post = async (path: string, kind: string, body: unknown, extra: Record<string, string> = {}) => {
  const r = await fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", "x-dejafix": kind, "x-dejafix-token": dashboardToken, origin: base, ...extra },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: (await r.json()) as any };
};

const portEntry = { title: "Port already in use", symptoms: ["EADDRINUSE: address already in use"], cause: "Another process holds the port.", fix: "npx kill-port 3000" };
const addPort = () => svc.add({ ...portEntry, status: "approved" });
const addOther = () =>
  svc.add({ title: "Module not found lodash", symptoms: ["Cannot find module 'lodash'"], cause: "Missing dependency.", fix: "npm install lodash", tags: ["tool:npm"], status: "proposed" });

describe("read API", () => {
  it("info", async () => {
    addPort();
    await start();
    const { status, body } = await get("/api/info");
    expect(status).toBe(200);
    expect(body.app).toBe("dejafix");
    expect(body.roots.project).toMatchObject({ dir: join(tmp, ".dejafix"), exists: true, count: 1 });
    expect(body.roots.global).toMatchObject({ exists: false, count: 0 });
  });

  it("summary counts, uses and lookups", async () => {
    const a = addPort().saved!;
    addOther();
    svc.recordUse(a.id);
    svc.lookup("EADDRINUSE: address already in use :::3000", { via: "cli" });
    svc.lookup("completely unrelated gibberish zzz", { via: "cli" });
    await start();
    const { body } = await get("/api/summary?scope=project");
    expect(body.counts).toEqual({ approved: 1, proposed: 1, stale: 0, retired: 0 });
    expect(body.mostUsed[0]).toMatchObject({ id: a.id, use_count: 1 });
    expect(body.lookupsThisWeek).toBe(2);
    expect(body.recentLookups).toHaveLength(2);
    expect(body.recentLookups[0].scope).toBe("project");
    expect(body.topProblems.find((t: any) => t.results.length)!.results[0]).toEqual({ id: a.id, title: a.title });
    expect(body.unmatched).toHaveLength(1);
    expect((await get("/api/summary?scope=global")).body.counts.approved).toBe(0);
    expect((await get("/api/summary?scope=nope")).status).toBe(400);
  });

  it("entries list, filters and q", async () => {
    addPort();
    const o = addOther().saved!;
    await start();
    const all = (await get("/api/entries")).body.entries;
    expect(all.map((e: any) => e.id)[0]).toBe(o.id); // proposed first
    expect((await get("/api/entries?status=approved")).body.entries).toHaveLength(1);
    expect((await get("/api/entries?q=LODASH")).body.entries.map((e: any) => e.id)).toEqual([o.id]);
    expect((await get("/api/entries?q=tool:npm")).body.entries).toHaveLength(1);
    expect((await get("/api/entries?scope=global")).body.entries).toHaveLength(0);
    expect((await get("/api/entries?status=bogus")).status).toBe(400);
  });

  it("entry detail with uses and similar, 404", async () => {
    const a = addPort().saved!;
    svc.add({ title: "Address already in use on port 8080", symptoms: ["EADDRINUSE: address already in use :::8080"], cause: "c", fix: "f", status: "approved", force: true });
    svc.recordUse(a.id, { by: "me" });
    await start();
    const { status, body } = await get(`/api/entries/project/${a.id}`);
    expect(status).toBe(200);
    expect(body.entry.file).toBe(`${a.id}.md`);
    expect(body.uses).toHaveLength(1);
    expect(body.similar.length).toBeGreaterThan(0);
    expect(body.similar.every((s: any) => s.id !== a.id)).toBe(true);
    expect(body.stale).toEqual({ stale: false, reasons: [] });
    expect((await get("/api/entries/project/nope")).status).toBe(404);
    expect((await get("/api/entries/global/nope")).status).toBe(404);
  });

  it("stale with an old last_used", async () => {
    const a = addPort().saved!;
    svc.store.update("project", a.id, {});
    const file = join(tmp, ".dejafix", `${a.id}.md`);
    const fs = await import("node:fs");
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^last_used:.*$/m, "last_used: 2020-01-01T00:00:00.000Z"));
    await start();
    const { body } = await get("/api/stale");
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0].reasons[0]).toMatch(/unused for/);
    expect((await get(`/api/entries/project/${a.id}`)).body.stale.stale).toBe(true);
    expect((await get("/api/summary")).body.counts.stale).toBe(1);
    expect((await get("/api/stale?scope=global")).body.entries).toHaveLength(0);
  });
});

describe("changes", () => {
  it("add, duplicate, force, redaction, refusal", async () => {
    await start();
    const body = { ...portEntry, tags: ["a"] };
    const r1 = await post("/api/entries", "add", body);
    expect(r1.status).toBe(201);
    expect(r1.body.entry).toMatchObject({ status: "approved", scope: "project" });
    expect(r1.body.entry.found_by).toMatch(/^person:/);
    const dup = await post("/api/entries", "add", body);
    expect(dup.status).toBe(409);
    expect(dup.body.duplicates[0]).toMatchObject({ id: r1.body.entry.id, scope: "project" });
    const forced = await post("/api/entries", "add", { ...body, force: true, scope: "global", status: "proposed" });
    expect(forced.status).toBe(201);
    expect(forced.body.entry).toMatchObject({ scope: "global", status: "proposed" });

    const red = await post("/api/entries", "add", { title: "Token problem", symptoms: ["401 bad token"], cause: "c", fix: "export GITHUB_TOKEN=ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789" });
    expect(red.status).toBe(201);
    expect(red.body.redactions.length).toBeGreaterThan(0);
    const saved = svc.store.get("project", red.body.entry.id)!;
    expect(saved.fix).not.toContain("ghp_" + "abcdef");
    expect(saved.fix).toContain("[REDACTED");

    const before = readdirSync(join(tmp, ".dejafix")).length;
    const refused = await post("/api/entries", "add", { title: "Odd", symptoms: ["odd error"], cause: "c", fix: "use aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5hJ7k as the value" });
    expect(refused.status).toBe(422);
    expect(refused.body.refused).toBeTruthy();
    expect(readdirSync(join(tmp, ".dejafix")).length).toBe(before);
    expect((await post("/api/entries", "add", { title: "x", symptoms: [], cause: "c", fix: "f" })).status).toBe(400);
  });

  it("edit with redaction and refusal", async () => {
    const a = addPort().saved!;
    await start();
    const ok = await post(`/api/entries/project/${a.id}`, "edit", { title: "New title", symptoms: ["one", "two"], tags: ["t"], notes: "mail me at bob@example.com" });
    expect(ok.status).toBe(200);
    expect(ok.body.entry).toMatchObject({ title: "New title", symptoms: ["one", "two"], tags: ["t"] });
    expect(ok.body.redactions).toContain("email");
    expect(svc.store.get("project", a.id)!.notes).not.toContain("bob@");
    const bad = await post(`/api/entries/project/${a.id}`, "edit", { fix: "value aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dE3fG5hJ7k" });
    expect(bad.status).toBe(422);
    expect(svc.store.get("project", a.id)!.fix).toBe("npx kill-port 3000");
    expect((await post(`/api/entries/project/${a.id}`, "edit", { symptoms: [] })).status).toBe(400);
    expect((await post(`/api/entries/project/${a.id}`, "edit", { title: 5 })).status).toBe(400);
    expect((await post("/api/entries/project/missing", "edit", { title: "x" })).status).toBe(404);
  });

  it("status change", async () => {
    const o = addOther().saved!;
    await start();
    const r = await post(`/api/entries/project/${o.id}/status`, "status", { status: "approved" });
    expect(r.status).toBe(200);
    expect(r.body.entry.status).toBe("approved");
    expect((await post(`/api/entries/project/${o.id}/status`, "status", { status: "weird" })).status).toBe(400);
    expect((await post(`/api/entries/project/${o.id}/status`, "status", { status: "retired" })).body.entry.status).toBe("retired");
  });

  it("merge, and refuse self-merge", async () => {
    const a = addPort().saved!;
    const o = addOther().saved!;
    await start();
    const self = await post(`/api/entries/project/${a.id}/merge`, "merge", { from: { scope: "project", id: a.id } });
    expect(self.status).toBe(400);
    const r = await post(`/api/entries/project/${a.id}/merge`, "merge", { from: { scope: "project", id: o.id } });
    expect(r.status).toBe(200);
    expect(r.body.entry.symptoms).toContain("Cannot find module 'lodash'");
    expect(svc.store.get("project", o.id)).toMatchObject({ status: "retired", merged_into: a.id });
    expect((await post(`/api/entries/project/${a.id}/merge`, "merge", { from: { scope: "project", id: "ghost" } })).status).toBe(404);
  });

  it("search matches, agentText, and no lookup log", async () => {
    addPort();
    addOther();
    await start();
    const text = "Error: listen EADDRINUSE: address already in use :::3000\n    at Server.setupListenHandle";
    const r = await post("/api/search", "search", { text });
    expect(r.status).toBe(200);
    expect(r.body.matches[0].entry).toMatchObject({ title: "Port already in use", cause: "Another process holds the port.", fix: "npx kill-port 3000" });
    expect(r.body.normalized).toBeTruthy();
    expect(r.body.lines.length).toBeGreaterThan(0);
    const direct = svc.lookup(text, { via: "cli", limit: 10, log: false });
    expect(r.body.agentText).toBe(formatLookup(direct));
    expect(svc.store.readLookups("project")).toHaveLength(0);
    // proposed entries only when asked
    const q = "Cannot find module 'lodash'";
    expect((await post("/api/search", "search", { text: q })).body.matches).toHaveLength(0);
    expect((await post("/api/search", "search", { text: q, includeProposed: true })).body.matches).toHaveLength(1);
  });
});

describe("security", () => {
  it("refuses POSTs that are not from the page", async () => {
    await start();
    const url = `${base}/api/entries`;
    const h = { "content-type": "application/json", "x-dejafix": "add", "x-dejafix-token": dashboardToken, origin: base };
    const body = JSON.stringify(portEntry);
    const send = (headers: Record<string, string>) => fetch(url, { method: "POST", headers, body }).then((r) => r.status);
    const { "x-dejafix-token": _t, ...noToken } = h;
    const { "x-dejafix": _k, ...noKind } = h;
    const { origin: _o, ...noOrigin } = h;
    expect(await send(noToken)).toBe(403);
    expect(await send({ ...h, "x-dejafix-token": "wrong" })).toBe(403);
    expect(await send(noKind)).toBe(403);
    expect(await send({ ...h, "x-dejafix": "edit" })).toBe(403);
    expect(await send(noOrigin)).toBe(403);
    expect(await send({ ...h, origin: "http://evil.example" })).toBe(403);
    expect(await send({ ...h, origin: `http://localhost:${dash!.port + 1}` })).toBe(403);
    expect(await send(h)).toBe(201);
  });

  it("refuses a wrong Host header", async () => {
    await start();
    const { request } = await import("node:http");
    const status = await new Promise<number>((done, fail) => {
      const req = request({ host: "127.0.0.1", port: dash!.port, path: "/api/info", headers: { host: "evil.example" } }, (res) => {
        res.resume();
        done(res.statusCode!);
      });
      req.on("error", fail);
      req.end();
    });
    expect(status).toBe(403);
  });

  it("415 for non-JSON and 413 for too big", async () => {
    await start();
    const h = { "x-dejafix": "add", "x-dejafix-token": dashboardToken, origin: base };
    const plain = await fetch(`${base}/api/entries`, { method: "POST", headers: { ...h, "content-type": "text/plain" }, body: "hello" });
    expect(plain.status).toBe(415);
    const big = await fetch(`${base}/api/entries`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ title: "x".repeat(70_000) }) });
    expect(big.status).toBe(413);
    const bad = await fetch(`${base}/api/entries`, { method: "POST", headers: { ...h, "content-type": "application/json" }, body: "{nope" });
    expect(bad.status).toBe(400);
  });

  it("api answers are not cached", async () => {
    await start();
    expect((await fetch(`${base}/api/info`)).headers.get("cache-control")).toBe("no-store");
  });
});

describe("static files", () => {
  function fakeUi() {
    const ui = join(tmp, "ui");
    mkdirSync(ui, { recursive: true });
    writeFileSync(join(ui, "index.html"), "<!doctype html><html><head><title>x</title></head><body>app</body></html>");
    writeFileSync(join(ui, "app.js"), "console.log(1)");
    writeFileSync(join(ui, "styles.css"), "body{}");
    return ui;
  }

  it("serves index.html with the token for / and client routes", async () => {
    fakeUi();
    await start();
    for (const p of ["/", "/review", "/entry/project/x", "/index.html"]) {
      const r = await fetch(base + p);
      const t = await r.text();
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("text/html");
      expect(t).toContain(`<meta name="dejafix-token" content="${dashboardToken}"></head>`);
    }
    const js = await fetch(`${base}/app.js`);
    expect(js.headers.get("content-type")).toContain("javascript");
    expect(await js.text()).toBe("console.log(1)");
    expect((await fetch(`${base}/styles.css`)).headers.get("content-type")).toContain("text/css");
  });

  it("does not leak files outside the folder", async () => {
    fakeUi();
    writeFileSync(join(tmp, "secret.txt"), "TOPSECRET");
    await start();
    for (const p of ["/..%2f..%2fpackage.json", "/..%2fsecret.txt", "/%2e%2e/secret.txt", "/../secret.txt", "/..%5csecret.txt"]) {
      const r = await fetch(base + p);
      const t = await r.text();
      expect(t).not.toContain("TOPSECRET");
      expect(t).not.toContain('"name": "dejafix"');
    }
  });

  it("says the UI is not built when index.html is missing", async () => {
    await start(join(tmp, "nothing"));
    const t = await (await fetch(base + "/")).text();
    expect(t).toContain("npm run build");
    expect(t).not.toContain(dashboardToken);
  });
});

/** Reads an SSE stream into `.text`; `until` waits for a substring (one pending read at a time, so nothing is lost). */
function sse(res: Response) {
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  const state = { text: "" };
  void (async () => {
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) return;
        state.text += dec.decode(r.value);
      }
    } catch {
      /* aborted */
    }
  })();
  return {
    state,
    async until(what: string, ms: number) {
      const end = Date.now() + ms;
      while (!state.text.includes(what) && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
      return state.text.includes(what);
    },
  };
}

describe("live updates", () => {
  it("sends hello, then change when a file is written", async () => {
    mkdirSync(join(tmp, ".dejafix"), { recursive: true });
    await start();
    const ctl = new AbortController();
    const res = await fetch(`${base}/api/events`, { signal: ctl.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const ev = sse(res);
    expect(await ev.until("event: hello", 3000)).toBe(true);
    ev.state.text = "";
    svc.add({ ...portEntry, status: "approved" });
    expect(await ev.until("event: change", 5000)).toBe(true);
    expect(ev.state.text).toContain('"scope":"project"');
    ctl.abort();
  }, 15000);

  it("waits for a root that does not exist yet", async () => {
    await start();
    const ctl = new AbortController();
    const ev = sse(await fetch(`${base}/api/events`, { signal: ctl.signal }));
    expect(await ev.until("event: hello", 3000)).toBe(true);
    svc.add({ ...portEntry, status: "approved" }); // creates the folder after the server started
    expect(await ev.until("event: change", 8000)).toBe(true);
    ctl.abort();
  }, 15000);
});

describe("dashboardHost", () => {
  it("is loopback unless the Docker image allows every address", () => {
    expect(dashboardHost({})).toBe("127.0.0.1");
    expect(dashboardHost({ DEJAFIX_HOST: "::1" })).toBe("::1");
    expect(dashboardHost({ DEJAFIX_HOST: "0.0.0.0", DEJAFIX_CONTAINER: "1" })).toBe("0.0.0.0");
    expect(() => dashboardHost({ DEJAFIX_HOST: "0.0.0.0" })).toThrow(/only listens on localhost/);
    expect(() => dashboardHost({ DEJAFIX_HOST: "192.168.1.5", DEJAFIX_CONTAINER: "1" })).toThrow(/only listens on localhost/);
  });
});
