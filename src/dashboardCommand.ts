// `dejafix dashboard [--port n] [--no-open] [--global]`: serves the web dashboard on localhost until
// Ctrl+C. The page is the one built into dist/ui.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { IO } from "./commands/io.js";
import { defaultIO } from "./commands/io.js";
import { startDashboard } from "./dashboard/http.js";
import { registerIfProject } from "./registry.js";

export const DASHBOARD_USAGE = `Usage: dejafix dashboard [--port n] [--no-open] [--global]

Serves the web dashboard on http://localhost:<port>/ (default 4660, or $DEJAFIX_PORT; the next free
port is used if it is taken). It only listens on this computer.
  --port n    use this port (0 picks a free one)
  --no-open   do not open the browser
  --global    open on the global runbook instead of the project's
If a dejafix dashboard already runs on that port it is reused: this project is added to it and its
address is printed (and opened), instead of starting a second server.
Press Ctrl+C to stop.`;

/**
 * Asks 127.0.0.1:<port> for /api/info. Gives the dashboard's address when what answers says it is
 * dejafix (`app: "dejafix"`); anything else (nothing, another app, bad JSON, too slow) gives undefined.
 */
export async function findRunningDashboard(port: number, timeoutMs = 1000): Promise<{ port: number; url: string; version?: string } | undefined> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/info`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return undefined;
    const info = (await r.json()) as { app?: unknown; version?: unknown };
    if (info?.app !== "dejafix") return undefined;
    return { port, url: `http://localhost:${port}/`, ...(typeof info.version === "string" ? { version: info.version } : {}) };
  } catch {
    return undefined;
  }
}

function openInBrowser(url: string): void {
  const [command, args] =
    process.platform === "win32" ? ["explorer.exe", [url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try {
    spawn(command!, args as string[], { stdio: "ignore", detached: true }).on("error", () => undefined).unref();
  } catch {
    // the address is printed anyway
  }
}

export async function runDashboardCommand(args: string[], io: IO = defaultIO()): Promise<number> {
  let v;
  try {
    v = parseArgs({
      args,
      options: { port: { type: "string" }, "no-open": { type: "boolean" }, global: { type: "boolean" }, help: { type: "boolean", short: "h" } },
    });
  } catch (e) {
    io.err(`${(e as Error).message}\n\n${DASHBOARD_USAGE}`);
    return 1;
  }
  if (v.values.help) {
    io.out(DASHBOARD_USAGE);
    return 0;
  }
  let port: number | undefined;
  if (v.values.port !== undefined) {
    port = Number(v.values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      io.err(`"${v.values.port}" is not a valid port.\n\n${DASHBOARD_USAGE}`);
      return 1;
    }
  }
  const service = io.service();
  const entry = registerIfProject(service.store.projectDir, { unhide: true }); // never fails; undefined outside a project

  // Reuse a dashboard that already runs: the port asked for, else 4660 (or DEJAFIX_PORT) and the ten after it.
  if (port !== 0) {
    const base = port ?? (process.env.DEJAFIX_PORT ? Number(process.env.DEJAFIX_PORT) : 4660);
    const last = port !== undefined ? base : base + 10;
    for (let p = base; p <= last && p <= 65535; p++) {
      const running = await findRunningDashboard(p);
      if (!running) continue;
      const q = new URLSearchParams();
      if (entry) q.set("project", entry.id);
      if (v.values.global) q.set("scope", "global");
      const url = q.toString() ? `${running.url}?${q}` : running.url;
      io.out(`A dejafix dashboard is already running on port ${p}; reusing it${entry ? ` (added ${entry.name})` : ""}.`);
      io.out(`Dashboard: ${url}`);
      if (!v.values["no-open"]) openInBrowser(url);
      return 0;
    }
  }
  let dashboard;
  try {
    dashboard = await startDashboard({ service, ...(port !== undefined ? { port } : {}), uiDir: fileURLToPath(new URL("./ui/", import.meta.url)) });
  } catch (e) {
    io.err((e as Error).message);
    return 1;
  }
  const url = v.values.global ? `${dashboard.url}?scope=global` : dashboard.url;
  io.out(`Project runbook: ${service.store.dir("project")}`);
  io.out(`Global runbook:  ${service.store.dir("global")}`);
  io.out(`Dashboard: ${url}`);
  if (!v.values["no-open"]) openInBrowser(url);
  io.out("Serving the dashboard. Press Ctrl+C to stop.");
  await new Promise<void>((done) => {
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
  await dashboard.close();
  return 0;
}
