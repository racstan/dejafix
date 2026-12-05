// GET /api/summary?scope=
import type { Route } from "../routes.js";
import { parseScope, summaryView } from "../views.js";

export const summaryRoutes: Route[] = [
  { method: "GET", pattern: /^\/api\/summary$/, handle: (c) => c.json(200, summaryView(c.service, parseScope(c.url.searchParams.get("scope")))) },
];
