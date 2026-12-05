// The dashboard's API routes. Each area keeps its routes in src/dashboard/routes/<area>.ts and adds
// one line to `routes` below. A route that changes something names its `header`: the request must
// then come from the dashboard's own page (x-dejafix: <header>, token, localhost Origin) or it is
// refused with 403 before it is handled. Thrown "No ..." errors answer 404, other errors 400.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Service } from "../service.js";
import type { ProjectsHub } from "./projects.js";
import { isFromDashboardPage, json, readJsonBody } from "./respond.js";
import { entryRoutes } from "./routes/entries.js";
import { infoRoutes } from "./routes/info.js";
import { projectRoutes } from "./routes/projects.js";
import { searchRoutes } from "./routes/search.js";
import { staleRoutes } from "./routes/stale.js";
import { summaryRoutes } from "./routes/summary.js";

export interface RouteContext {
  /** The project the request names with ?project=, else the default one. */
  service: Service;
  hub: ProjectsHub;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  /** What the route's pattern captured, already decoded. */
  match: string[];
  /** The JSON object sent; when it is wrong the request is answered and this gives undefined. */
  body(): Promise<Record<string, unknown> | undefined>;
  json(status: number, body: unknown): void;
}

export interface Route {
  method: "GET" | "POST";
  pattern: RegExp;
  header?: string;
  handle(ctx: RouteContext): void | Promise<void>;
}

export const routes: Route[] = [...infoRoutes, ...projectRoutes, ...summaryRoutes, ...entryRoutes, ...searchRoutes, ...staleRoutes];

/** Runs the route that matches, if any; false when none does. */
export async function runRoute(hub: ProjectsHub, req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const method = req.method === "HEAD" ? "GET" : req.method;
  for (const route of routes) {
    if (route.method !== method) continue;
    const m = route.pattern.exec(url.pathname);
    if (!m) continue;
    if (route.header && !isFromDashboardPage(req, route.header)) {
      json(res, 403, { error: "That request did not come from the dashboard page." });
      return true;
    }
    try {
      const ctx: RouteContext = {
        service: hub.service(url.searchParams.get("project")),
        hub,
        req,
        res,
        url,
        match: m.slice(1).map((s) => decodeURIComponent(s)),
        body: () => readJsonBody(req, res),
        json: (status, body) => json(res, status, body),
      };
      await route.handle(ctx);
    } catch (e) {
      if (res.headersSent) return true;
      const message = e instanceof Error ? e.message : String(e);
      json(res, message.startsWith("No ") ? 404 : 400, { error: message });
    }
    return true;
  }
  return false;
}
