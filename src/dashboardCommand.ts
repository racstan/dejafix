// `dejafix dashboard [--port n] [--no-open] [--global]`: serves the web dashboard on localhost until
// Ctrl+C. The page is the one built into dist/ui.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { IO } from "./commands/io.js";
import { defaultIO } from "./commands/io.js";
import { startDashboard } from "./dashboard/http.js";

export const DASHBOARD_USAGE = `Usage: dejafix dashboard [--port n] [--no-open] [--global]

Serves the web dashboard on http://localhost:<port>/ (default 4848, or $DEJAFIX_PORT; the next free
port is used if it is taken). It only listens on this computer.
  --port n    use this port (0 picks a free one)
  --no-open   do not open the browser
  --global    open on the global runbook instead of the project's
Press Ctrl+C to stop.`;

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
