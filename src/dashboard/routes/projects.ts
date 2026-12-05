// GET /api/projects and POST /api/projects/remove: the projects one dashboard serves.
import type { Route } from "../routes.js";

export const projectRoutes: Route[] = [
  { method: "GET", pattern: /^\/api\/projects$/, handle: (c) => c.json(200, c.hub.list()) },
  {
    method: "POST",
    pattern: /^\/api\/projects\/remove$/,
    header: "remove",
    async handle(c) {
      const b = await c.body();
      if (!b) return;
      if (typeof b.id !== "string") throw new Error("id must be text");
      const e = c.hub.remove(b.id);
      c.json(200, { removed: { id: e.id, name: e.name, root: e.root } });
    },
  },
];
