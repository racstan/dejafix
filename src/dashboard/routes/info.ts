// GET /api/info
import type { Route } from "../routes.js";
import { infoView } from "../views.js";

export const infoRoutes: Route[] = [{ method: "GET", pattern: /^\/api\/info$/, handle: (c) => c.json(200, infoView(c.service)) }];
