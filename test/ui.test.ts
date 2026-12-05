// Tests for the dashboard page's pure modules (no browser, no jsdom).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError, type NewEntryBody, createApi, postHeaders, scopeQuery, setSelectedProject } from "../src/ui/api.js";
import { ago, commaList, lines, projectInitials } from "../src/ui/format.js";
import { renderMarkdown } from "../src/ui/markdown.js";
import { formatPath, parseLocation } from "../src/ui/route.js";
import { nextTheme, parseTheme, resolveTheme } from "../src/ui/theme.js";

const md = (s: string) => renderToStaticMarkup(createElement("div", null, ...renderMarkdown(s)));

describe("route", () => {
  it("parses every page", () => {
    expect(parseLocation("/").route).toEqual({ name: "home" });
    expect(parseLocation("/review").route).toEqual({ name: "review" });
    expect(parseLocation("/entries").route).toEqual({ name: "entries" });
    expect(parseLocation("/stale").route).toEqual({ name: "stale" });
    expect(parseLocation("/search", "?text=EADDRINUSE%20%3A%3A%3A3000").route).toEqual({ name: "search", text: "EADDRINUSE :::3000" });
    expect(parseLocation("/add", "?symptom=oops").route).toEqual({ name: "add", symptom: "oops" });
    expect(parseLocation("/entry/global/my%20id").route).toEqual({ name: "entry", scope: "global", id: "my id" });
  });
  it("falls back to missing", () => {
    expect(parseLocation("/nope").route).toEqual({ name: "missing" });
    expect(parseLocation("/entry/other/x").route).toEqual({ name: "missing" });
    expect(parseLocation("/entry/project/%E0%A4%A").route).toEqual({ name: "missing" });
  });
  it("keeps the scope, defaulting to all", () => {
    expect(parseLocation("/", "").scope).toBe("all");
    expect(parseLocation("/", "?scope=global").scope).toBe("global");
    expect(parseLocation("/", "?scope=bogus").scope).toBe("all");
  });
  it("reads the selected project and the All projects page", () => {
    expect(parseLocation("/review", "?project=acme-1a2b3c").project).toBe("acme-1a2b3c");
    expect(parseLocation("/review", "").project).toBeUndefined();
    expect(parseLocation("/review", "?project=").project).toBeUndefined();
    expect(parseLocation("/projects").route).toEqual({ name: "projects" });
    expect(parseLocation("/", "?project=p&scope=global")).toEqual({ route: { name: "home" }, scope: "global", project: "p" });
  });
  it("writes the project into the address", () => {
    expect(formatPath({ name: "home" }, "all", "p-1")).toBe("/?project=p-1");
    expect(formatPath({ name: "projects" })).toBe("/projects");
    expect(formatPath({ name: "review" }, "global", "p-1")).toBe("/review?project=p-1&scope=global");
    expect(formatPath({ name: "entry", scope: "project", id: "x" }, "all", "a b")).toBe("/entry/project/x?project=a+b");
    for (const loc of [
      { route: { name: "stale" }, scope: "project", project: "acme-1a2b3c" },
      { route: { name: "search", text: "q" }, scope: "all", project: "odd id&x" },
      { route: { name: "projects" }, scope: "all", project: "p" },
    ] as const) {
      const [path, query] = formatPath(loc.route, loc.scope, loc.project).split("?");
      expect(parseLocation(path!, query ? `?${query}` : "")).toEqual(loc);
    }
  });
  it("adds the selected project to API calls", async () => {
    const urls: string[] = [];
    const api = createApi(async (u) => { urls.push(u); return { ok: true, status: 200, text: async () => "{}" }; }, () => "t");
    setSelectedProject("p-1");
    await api.summary("all");
    await api.setStatus("project", "x y", "approved");
    setSelectedProject(undefined);
    await api.summary("global");
    expect(urls).toEqual(["/api/summary?project=p-1", "/api/entries/project/x%20y/status?project=p-1", "/api/summary?scope=global"]);
  });
  it("formats paths and round-trips", () => {
    expect(formatPath({ name: "home" })).toBe("/");
    expect(formatPath({ name: "review" }, "project")).toBe("/review?scope=project");
    expect(formatPath({ name: "search", text: "a b" })).toBe("/search?text=a+b");
    for (const loc of [
      { route: { name: "entry", scope: "project", id: "a/b c" }, scope: "global" },
      { route: { name: "search", text: "x&y=z" }, scope: "project" },
      { route: { name: "add", symptom: "boom" }, scope: "all" },
    ] as const) {
      const [path, query] = formatPath(loc.route, loc.scope).split("?");
      expect(parseLocation(path!, query ? `?${query}` : "")).toEqual(loc);
    }
  });
});

describe("projectInitials", () => {
  it("takes the first letters of the first two words", () => {
    expect(projectInitials("acme-shop")).toBe("AS");
    expect(projectInitials("dejafix")).toBe("D");
    expect(projectInitials("  ")).toBe("?");
  });
});

describe("markdown", () => {
  it("renders paragraphs, lists, code and inline styles", () => {
    const html = md("Run **this**:\n\n- one `a`\n- two\n\n1. first\n2. second\n\n```sh\nnpm test\n```");
    expect(html).toContain("<p>Run <strong>this</strong>:</p>");
    expect(html).toContain("<ul><li>one <code>a</code></li><li>two</li></ul>");
    expect(html).toContain("<ol><li>first</li><li>second</li></ol>");
    expect(html).toContain('<pre class="md-code"><code>npm test</code></pre>');
  });
  it("escapes HTML, including script tags", () => {
    const html = md("<script>alert(1)</script> and `<b>x</b>`\n\n```\n<img src=x onerror=alert(1)>\n```");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });
  it("shows links as text, never as anchors", () => {
    const html = md("see [the docs](javascript:alert(1)) now");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("href");
    expect(html).toContain("the docs (javascript:alert(1");
  });
  it("copes with empty input and unclosed fences", () => {
    expect(md("")).toBe("<div></div>");
    expect(md("```\nstill code")).toContain("still code");
  });
});

describe("api client", () => {
  const fake = (status: number, body: unknown, calls: { url: string; init?: RequestInit }[] = []) =>
    async (url: string, init?: RequestInit) => {
      calls.push({ url, ...(init ? { init } : {}) });
      return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
    };

  it("builds POST headers with kind and token", () => {
    expect(postHeaders("edit", "tok")).toEqual({ "content-type": "application/json", "x-dejafix": "edit", "x-dejafix-token": "tok" });
  });
  it("sends changes with the kind header, token and JSON body", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createApi(fake(200, { entry: {} }, calls), () => "secret");
    await api.setStatus("project", "my id", "approved");
    const c = calls[0]!;
    expect(c.url).toBe("/api/entries/project/my%20id/status");
    expect(c.init?.method).toBe("POST");
    expect(c.init?.headers).toMatchObject({ "x-dejafix": "status", "x-dejafix-token": "secret", "content-type": "application/json" });
    expect(JSON.parse(String(c.init?.body))).toEqual({ status: "approved" });
  });
  it("merges into the first entry, naming the other as `from`", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createApi(fake(200, {}, calls), () => "t");
    await api.merge("global", "keep", { scope: "project", id: "drop" });
    expect(calls[0]!.url).toBe("/api/entries/global/keep/merge");
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ from: { scope: "project", id: "drop" } });
  });
  it("GETs with the scope in the query and no headers", async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const api = createApi(fake(200, { entries: [] }, calls), () => "t");
    await api.entries("global", "proposed", "port");
    await api.summary("all");
    expect(calls[0]!.url).toBe("/api/entries?scope=global&status=proposed&q=port");
    expect(calls[0]!.init).toBeUndefined();
    expect(calls[1]!.url).toBe("/api/summary");
  });
  it("hands back 409 and 422 answers from add, and throws on other failures", async () => {
    const body: NewEntryBody = { title: "t", symptoms: ["s"], cause: "c", fix: "f", scope: "project", status: "approved" };
    const dup = await createApi(fake(409, { duplicates: [{ id: "x" }] }), () => "t").add(body);
    expect(dup.status).toBe(409);
    const refused = await createApi(fake(422, { refused: "looks secret" }), () => "t").add(body);
    expect(refused.data.refused).toBe("looks secret");
    await expect(createApi(fake(403, { error: "no" }), () => "t").add(body)).rejects.toMatchObject({ message: "no", status: 403 });
  });
  it("turns a network failure into a friendly error", async () => {
    const api = createApi(async () => { throw new TypeError("fetch failed"); }, () => "t");
    await expect(api.info()).rejects.toBeInstanceOf(ApiError);
  });
  it("builds scope queries", () => {
    expect(scopeQuery("all")).toBe("");
    expect(scopeQuery("project", { q: "a b", status: undefined })).toBe("?scope=project&q=a+b");
  });
});

describe("theme", () => {
  it("cycles System, Light, Dark", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });
  it("resolves to the two looks", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
  it("ignores a bad saved value", () => {
    expect(parseTheme("purple")).toBe("system");
    expect(parseTheme(null)).toBe("system");
    expect(parseTheme("dark")).toBe("dark");
  });
});

describe("format", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  it("says how long ago", () => {
    expect(ago(null)).toBe("never");
    expect(ago("2026-12-05T11:59:40Z", now)).toBe("just now");
    expect(ago("2026-12-05T09:00:00Z", now)).toBe("3 hours ago");
    expect(ago("2026-12-04T11:00:00Z", now)).toBe("1 day ago");
    expect(ago("2026-10-05T12:00:00Z", now)).toBe("2 months ago");
  });
  it("splits lines and comma lists", () => {
    expect(lines(" a \r\n\n b ")).toEqual(["a", "b"]);
    expect(commaList("os:windows, ,tool:npm")).toEqual(["os:windows", "tool:npm"]);
  });
});
