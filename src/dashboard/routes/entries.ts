// Entries: list, detail, add, edit, status, merge.
import { userInfo } from "node:os";
import type { EntryStatus, Scope } from "../../types.js";
import type { Route } from "../routes.js";
import { entriesView, entryView, parseOneScope, parseScope, summaryOf } from "../views.js";

const ENTRY = "^\\/api\\/entries\\/(project|global)\\/([^/]+)";

const strings = (v: unknown, name: string): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`${name} must be a list of text`);
  return v as string[];
};
const text = (v: unknown, name: string): string => {
  if (typeof v !== "string") throw new Error(`${name} must be text`);
  return v;
};
const osUser = (): string => {
  try {
    return userInfo().username;
  } catch {
    return "unknown";
  }
};

export const entryRoutes: Route[] = [
  {
    method: "GET",
    pattern: /^\/api\/entries$/,
    handle: (c) => {
      const q = c.url.searchParams;
      c.json(200, entriesView(c.service, parseScope(q.get("scope")), q.get("status") || undefined, q.get("q") || undefined));
    },
  },
  { method: "GET", pattern: new RegExp(`${ENTRY}$`), handle: (c) => c.json(200, entryView(c.service, parseOneScope(c.match[0]!), c.match[1]!)) },
  {
    method: "POST",
    pattern: /^\/api\/entries$/,
    header: "add",
    async handle(c) {
      const b = await c.body();
      if (!b) return;
      const scope = b.scope === undefined ? "project" : parseOneScope(text(b.scope, "scope"));
      const status = b.status === undefined ? "approved" : text(b.status, "status");
      if (status !== "approved" && status !== "proposed") throw new Error('status must be "approved" or "proposed"');
      const r = c.service.add({
        title: text(b.title, "title"),
        symptoms: strings(b.symptoms, "symptoms"),
        cause: text(b.cause, "cause"),
        fix: text(b.fix, "fix"),
        ...(b.notes !== undefined ? { notes: text(b.notes, "notes") } : {}),
        ...(b.tags !== undefined ? { tags: strings(b.tags, "tags") } : {}),
        scope,
        status: status as EntryStatus,
        found_by: b.found_by === undefined ? `person:${osUser()}` : text(b.found_by, "found_by"),
        force: b.force === true,
      });
      if (r.refused) return c.json(422, { refused: r.refused, redactions: r.redactions });
      if (r.duplicates) {
        const duplicates = r.duplicates.map((m) => ({ id: m.entry.id, scope: m.entry.scope, title: m.entry.title, status: m.entry.status, score: m.score }));
        return c.json(409, { duplicates, redactions: r.redactions });
      }
      c.json(201, { entry: summaryOf(r.saved!), redactions: r.redactions });
    },
  },
  {
    method: "POST",
    pattern: new RegExp(`${ENTRY}$`),
    header: "edit",
    async handle(c) {
      const b = await c.body();
      if (!b) return;
      const patch: Record<string, unknown> = {};
      for (const k of ["title", "cause", "fix", "notes"]) if (b[k] !== undefined) patch[k] = text(b[k], k);
      for (const k of ["symptoms", "tags"]) if (b[k] !== undefined) patch[k] = strings(b[k], k);
      const r = c.service.update(c.match[0] as Scope, c.match[1]!, patch);
      if (r.refused) return c.json(422, { refused: r.refused, redactions: r.redactions });
      c.json(200, { entry: summaryOf(r.saved!), redactions: r.redactions });
    },
  },
  {
    method: "POST",
    pattern: new RegExp(`${ENTRY}/status$`),
    header: "status",
    async handle(c) {
      const b = await c.body();
      if (!b) return;
      const status = text(b.status, "status");
      if (status !== "approved" && status !== "proposed" && status !== "retired") throw new Error('status must be "approved", "proposed" or "retired"');
      c.json(200, { entry: summaryOf(c.service.store.setStatus(c.match[0] as Scope, c.match[1]!, status)) });
    },
  },
  {
    method: "POST",
    pattern: new RegExp(`${ENTRY}/merge$`),
    header: "merge",
    async handle(c) {
      const b = await c.body();
      if (!b) return;
      const from = b.from as { scope?: unknown; id?: unknown } | undefined;
      if (!from || typeof from !== "object" || typeof from.id !== "string") throw new Error("from must be { scope, id }");
      const fromScope = parseOneScope(text(from.scope, "from.scope"));
      c.json(200, { entry: summaryOf(c.service.store.merge(c.match[0] as Scope, c.match[1]!, fromScope, from.id)) });
    },
  },
];
