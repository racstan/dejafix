// POST /api/search: what an agent would find for this text, without logging a lookup.
import type { Route } from "../routes.js";
import { BODY_LIMIT, answerTooBig } from "../respond.js";
import { parseScope, searchView } from "../views.js";

export const searchRoutes: Route[] = [
  {
    method: "POST",
    pattern: /^\/api\/search$/,
    header: "search",
    async handle(c) {
      const body = await c.body();
      if (!body) return;
      if (typeof body.text !== "string") throw new Error("text must be text");
      if (body.text.length > BODY_LIMIT) return answerTooBig(c.res);
      const scope = parseScope(typeof body.scope === "string" ? body.scope : undefined);
      c.json(200, searchView(c.service, body.text, body.includeProposed === true, scope));
    },
  },
];
