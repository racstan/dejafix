// GET /api/stale?scope=
import type { Route } from "../routes.js";
import { parseScope, staleView } from "../views.js";

export const staleRoutes: Route[] = [
  { method: "GET", pattern: /^\/api\/stale$/, handle: (c) => c.json(200, staleView(c.service, parseScope(c.url.searchParams.get("scope")))) },
];
