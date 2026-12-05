// The dashboard server: Node's http, bound to 127.0.0.1 only (in the Docker image: every address of the
// container, whose port is published on the host's 127.0.0.1; see dashboardHost). Serves the built UI, the JSON API
// (routes.ts) and a server-sent-events stream that tells open pages when the runbook changed.
// Security: Host must be localhost (DNS rebinding), every POST needs the page's token (respond.ts).
import { readFileSync, statSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";
import { Service } from "../service.js";
import { Store } from "../store.js";
import { ProjectsHub } from "./projects.js";
import { dashboardToken, json } from "./respond.js";
import { runRoute } from "./routes.js";
import { watchRoot } from "./watch.js";

export interface DashboardOptions {
  service?: Service;
  /** 0 picks any free port (tests). Default DEJAFIX_PORT or 4660; taken ports are skipped up to +10. */
  port?: number;
  /** Loopback only; default dashboardHost(). */
  host?: "127.0.0.1" | "::1";
  /** Folder holding the built page (index.html, app.js, styles.css, favicon.svg). */
  uiDir: string;
  projectDir?: string;
  globalDir?: string;
  /** Registry file listing the projects to serve (default: DEJAFIX_REGISTRY or `<global>/projects.json`). */
  registryFile?: string;
  /** How often the registry is re-read for projects registered after start (default 3 s). */
  registryPollMs?: number;
}

export interface Dashboard {
  url: string;
  port: number;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const NOT_BUILT = "<!doctype html><meta charset=utf-8><title>dejafix</title><p>The dashboard page is not built yet. Run <code>npm run build</code>.";

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function sendIndex(res: ServerResponse, uiDir: string, head: boolean): void {
  const file = join(uiDir, "index.html");
  let html = NOT_BUILT;
  if (isFile(file)) {
    const meta = `<meta name="dejafix-token" content="${dashboardToken}">`;
    html = readFileSync(file, "utf8");
    html = html.includes("</head>") ? html.replace("</head>", `${meta}</head>`) : meta + html;
  }
  res.writeHead(200, { "content-type": TYPES[".html"]!, "cache-control": "no-store" });
  res.end(head ? undefined : html);
}

function serveStatic(res: ServerResponse, uiDir: string, pathname: string, head: boolean): void {
  const rel = decodeURIComponent(pathname);
  const root = resolve(uiDir);
  const file = resolve(root, `.${rel.startsWith("/") ? rel : `/${rel}`}`);
  const inside = file.startsWith(root + sep) && !rel.includes("\0");
  if (!inside || !isFile(file) || file === join(root, "index.html")) return sendIndex(res, uiDir, head);
  res.writeHead(200, { "content-type": TYPES[extname(file).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-cache" });
  res.end(head ? undefined : readFileSync(file));
}

function listen(server: Server, port: number, host: string): Promise<"ok" | "in use"> {
  return new Promise((done, fail) => {
    const onError = (e: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      if (e.code === "EADDRINUSE" || e.code === "EACCES") done("in use");
      else fail(e);
    };
    const onListening = () => {
      server.off("error", onError);
      done("ok");
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

/**
 * The address the dashboard listens on: 127.0.0.1, unless DEJAFIX_HOST names another loopback address,
 * or, only inside the Docker image (DEJAFIX_CONTAINER=1), every address (0.0.0.0 or ::), so Docker can
 * forward the port published on the host's 127.0.0.1. Anything else is refused.
 */
export function dashboardHost(env: NodeJS.ProcessEnv = process.env): string {
  const host = env.DEJAFIX_HOST?.trim() || "127.0.0.1";
  if (host === "127.0.0.1" || host === "::1") return host;
  if ((host === "0.0.0.0" || host === "::") && env.DEJAFIX_CONTAINER === "1") return host;
  throw new Error(`The dashboard only listens on localhost (DEJAFIX_HOST is "${host}").`);
}

export async function startDashboard(opts: DashboardOptions): Promise<Dashboard> {
  const host = opts.host ?? dashboardHost();
  const service = opts.service ?? new Service(new Store({ projectDir: opts.projectDir, globalDir: opts.globalDir }));
  const hub = new ProjectsHub(service, opts.registryFile);
  const clients = new Set<ServerResponse>();
  const send = (event: string, data: unknown) => {
    for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const hostOk = (h: string | undefined): boolean => {
    const port = (server.address() as AddressInfo).port;
    return h !== undefined && [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`].includes(h.toLowerCase());
  };

  const server = createServer((req, res) => {
    void (async () => {
      if (!hostOk(req.headers.host)) return json(res, 403, { error: "Unexpected Host header." });
      const method = req.method ?? "GET";
      if (method !== "GET" && method !== "HEAD" && method !== "POST") return json(res, 405, { error: "Method not allowed." });
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      try {
        if (path === "/api/events" && method === "GET") {
          res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
          res.write("retry: 2000\nevent: hello\ndata: {}\n\n");
          clients.add(res);
          req.on("close", () => clients.delete(res));
          return;
        }
        if (path.startsWith("/api/") || path === "/api") {
          if (!(await runRoute(hub, req, res, url))) json(res, 404, { error: "No such endpoint." });
          return;
        }
        if (method === "POST") return json(res, 404, { error: "No such endpoint." });
        serveStatic(res, opts.uiDir, path, method === "HEAD");
      } catch (e) {
        if (res.headersSent) return;
        json(res, e instanceof URIError ? 400 : 500, { error: e instanceof Error ? e.message : String(e) });
      }
    })();
  });

  const base = opts.port ?? (process.env.DEJAFIX_PORT ? Number(process.env.DEJAFIX_PORT) : 4660);
  const last = base === 0 ? 0 : base + 10;
  let port = base;
  for (;;) {
    if ((await listen(server, port, host)) === "ok") break;
    if (port >= last) throw new Error(`Could not start the dashboard: ports ${base} to ${last} are all in use. Stop the other process or pass --port.`);
    port++;
  }
  const actual = (server.address() as AddressInfo).port;

  // Watch every project's runbook plus the global one; re-read the registry now and then so projects
  // registered after the start are picked up, and folders that went away are dropped.
  const stops = new Map<string, () => void>();
  const syncWatchers = () => {
    const want = hub.watchTargets();
    for (const [dir, stop] of stops) {
      if (!want.has(dir)) {
        stop();
        stops.delete(dir);
      }
    }
    for (const [dir, t] of want) {
      if (!stops.has(dir)) stops.set(dir, watchRoot(dir, () => send("change", { scope: t.scope, project: t.project })));
    }
  };
  syncWatchers();
  const sync = setInterval(syncWatchers, opts.registryPollMs ?? 3000);
  sync.unref();
  const ping = setInterval(() => {
    for (const c of clients) c.write(": ping\n\n");
  }, 25_000);
  ping.unref();

  return {
    url: `http://localhost:${actual}/`,
    port: actual,
    close: () =>
      new Promise<void>((done) => {
        clearInterval(ping);
        clearInterval(sync);
        for (const stop of stops.values()) stop();
        for (const c of clients) c.end();
        clients.clear();
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}

