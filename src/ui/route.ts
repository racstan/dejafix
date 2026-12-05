// Pure: turns a browser location into a page and back. The scope switch lives in `?scope=`
// (default "all", left out of the address); the selected project in `?project=<id>` (left out when it is the
// default one); a search carries `?text=`, the add form `?symptom=`.
import type { Scope } from "../types.js";

export type ScopeSel = "all" | Scope;

export type Route =
  | { name: "home" }
  | { name: "review" }
  | { name: "search"; text: string }
  | { name: "entry"; scope: Scope; id: string }
  | { name: "entries" }
  | { name: "add"; symptom: string }
  | { name: "stale" }
  | { name: "projects" }
  | { name: "missing" };

export interface Location {
  route: Route;
  scope: ScopeSel;
  /** From `?project=`; undefined = the dashboard's default project. */
  project?: string;
}

export function parseScope(v: string | null | undefined): ScopeSel {
  return v === "project" || v === "global" ? v : "all";
}

export function parseLocation(pathname: string, search = ""): Location {
  const q = new URLSearchParams(search);
  const scope = parseScope(q.get("scope"));
  const project = q.get("project") || undefined;
  const parts = pathname.split("/").filter(Boolean);
  const [a, b, c] = parts;
  let route: Route = { name: "missing" };
  if (parts.length === 0) route = { name: "home" };
  else if (parts.length === 1 && a === "review") route = { name: "review" };
  else if (parts.length === 1 && a === "search") route = { name: "search", text: q.get("text") ?? "" };
  else if (parts.length === 1 && a === "entries") route = { name: "entries" };
  else if (parts.length === 1 && a === "add") route = { name: "add", symptom: q.get("symptom") ?? "" };
  else if (parts.length === 1 && a === "stale") route = { name: "stale" };
  else if (parts.length === 1 && a === "projects") route = { name: "projects" };
  else if (parts.length === 3 && a === "entry" && (b === "project" || b === "global") && c) {
    try {
      route = { name: "entry", scope: b, id: decodeURIComponent(c) };
    } catch {
      /* a broken %-escape: stays "missing" */
    }
  }
  return project ? { route, scope, project } : { route, scope };
}

export function formatPath(route: Route, scope: ScopeSel = "all", project?: string): string {
  const q = new URLSearchParams();
  let path = "/";
  switch (route.name) {
    case "review": path = "/review"; break;
    case "entries": path = "/entries"; break;
    case "stale": path = "/stale"; break;
    case "projects": path = "/projects"; break;
    case "search":
      path = "/search";
      if (route.text) q.set("text", route.text);
      break;
    case "add":
      path = "/add";
      if (route.symptom) q.set("symptom", route.symptom);
      break;
    case "entry": path = `/entry/${route.scope}/${encodeURIComponent(route.id)}`; break;
    default: break;
  }
  if (project) q.set("project", project);
  if (scope !== "all") q.set("scope", scope);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** The sidebar item a page belongs to. */
export function navKey(route: Route): string {
  return route.name === "entry" ? "entries" : route.name;
}
