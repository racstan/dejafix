import { describe, expect, it } from "vitest";
import { findDuplicates } from "../src/dedupe.js";
import { parseEntry, serializeEntry, slugify } from "../src/entry.js";
import { rank } from "../src/match.js";
import { errorLines, normalizeError } from "../src/normalize.js";
import { redact, redactEntry } from "../src/redact.js";
import { staleness } from "../src/versions.js";
import type { Entry, StoredEntry } from "../src/types.js";

export function mk(over: Partial<StoredEntry> & { id: string; title: string }): StoredEntry {
  return {
    symptoms: [],
    tags: [],
    status: "approved",
    created: "2026-01-01T00:00:00.000Z",
    last_used: null,
    use_count: 0,
    found_by: "person:test",
    cause: "c",
    fix: "f",
    notes: "",
    scope: "project",
    file: `/x/${over.id}.md`,
    ...over,
  };
}

describe("normalizeError", () => {
  it("strips ANSI and lowercases", () => {
    expect(normalizeError("\u001b[31mError:\u001b[0m  Boom")).toBe("error: boom");
  });
  it("replaces Windows and POSIX paths", () => {
    expect(normalizeError("ENOENT: no such file C:\\Users\\bob\\app\\x.js")).toBe("enoent: no such file <path>");
    expect(normalizeError("open \\\\srv\\share\\a.txt failed")).toBe("open <path> failed");
    expect(normalizeError("cannot find /usr/lib/node_modules/x/index.js here")).toBe("cannot find <path> here");
    expect(normalizeError("see ./src/a/b.ts and ~/proj/c")).toBe("see <path> and <path>");
  });
  it("removes line:col", () => {
    expect(normalizeError("C:\\a\\b.js:12:5 boom")).toBe("<path> boom");
  });
  it("handles ports, ips, urls", () => {
    expect(normalizeError("address already in use :::3000")).toBe("address already in use <ip>:<port>");
    expect(normalizeError("use 127.0.0.1:5173")).toBe("use <ip>:<port>");
    expect(normalizeError("listening on port 8080")).toBe("listening on port <port>");
    expect(normalizeError("fetch https://example.com/a?b=1 failed")).toBe("fetch <url> failed");
    expect(normalizeError("localhost:3000 refused")).toBe("localhost:<port> refused");
  });
  it("handles times, durations and ids", () => {
    expect(normalizeError("2026-03-04T10:11:12.345Z failed after 12ms and 3.2s")).toBe("<time> failed after <time> and <time>");
    expect(normalizeError("id 123e4567-e89b-12d3-a456-426614174000 pid 4321 sha 9fceb02d0ae598e")).toBe("id <id> pid <id> sha <id>");
  });
  it("keeps error codes", () => {
    expect(normalizeError("npm ERR! code ERESOLVE 401")).toBe("npm err! code eresolve 401");
  });
});

describe("errorLines", () => {
  it("picks error lines from a trace and dedupes", () => {
    const raw = [
      "> app@1.0.0 test",
      "Starting...",
      "Error: connect ECONNREFUSED 127.0.0.1:5432",
      "    at TCPConnectWrap.afterConnect (node:net:1:1)",
      "Error: connect ECONNREFUSED 127.0.0.1:5433",
      "npm ERR! code ELIFECYCLE",
    ].join("\n");
    expect(errorLines(raw)).toEqual(["Error: connect ECONNREFUSED 127.0.0.1:5432", "npm ERR! code ELIFECYCLE"]);
  });
  it("falls back to first lines", () => {
    expect(errorLines("hello\nworld")).toEqual(["hello", "world"]);
  });
  it("caps at 10", () => {
    const raw = Array.from({ length: 30 }, (_, i) => `Error: thing${"x".repeat(i)}`).join("\n");
    expect(errorLines(raw).length).toBe(10);
  });
});

const port = mk({ id: "port-in-use", title: "Port already in use", symptoms: ["EADDRINUSE: address already in use"] });
const token = mk({ id: "expired-token", title: "Expired token gives 401", symptoms: ["401 Unauthorized", "token expired"] });
const db = mk({ id: "db-down", title: "Database connection refused", symptoms: ["/ECONNREFUSED.*5432/i"] });
const all = [port, token, db];

describe("rank", () => {
  it("matches the POSIX and Windows EADDRINUSE variants", () => {
    expect(rank("Error: listen EADDRINUSE: address already in use :::3000", all)[0]?.entry.id).toBe("port-in-use");
    expect(rank("Error: listen EADDRINUSE: address already in use 127.0.0.1:5173", all)[0]?.entry.id).toBe("port-in-use");
  });
  it("ranks the 401 entry above the port entry", () => {
    const r = rank("Request failed with 401: token expired", all);
    expect(r[0]?.entry.id).toBe("expired-token");
    const p = r.findIndex((m) => m.entry.id === "port-in-use");
    expect(p === -1 || p > 0).toBe(true);
  });
  it("matches regex symptoms with score 1", () => {
    const r = rank("Error: connect ECONNREFUSED 127.0.0.1:5432", all);
    expect(r[0]?.entry.id).toBe("db-down");
    expect(r[0]?.score).toBe(1);
  });
  it("survives bad regexes", () => {
    const bad = mk({ id: "bad", title: "Bad", symptoms: ["/(/"] });
    expect(() => rank("anything", [bad])).not.toThrow();
  });
  it("finds a symptom inside a long stack trace", () => {
    const trace = `> npm test\nsome noise\nError: listen EADDRINUSE: address already in use :::4000\n    at Server.setupListenHandle (node:net:1:1)\nnpm ERR! code ELIFECYCLE`;
    expect(rank(trace, all)[0]?.entry.id).toBe("port-in-use");
  });
  it("returns nothing for unrelated text", () => {
    expect(rank("the quick brown fox jumps over the lazy dog", all)).toEqual([]);
    expect(rank("", all)).toEqual([]);
  });
  it("skips retired entries", () => {
    expect(rank("EADDRINUSE: address already in use", [{ ...port, status: "retired" }])).toEqual([]);
  });
  it("breaks ties by approved, use_count, last_used", () => {
    const a = mk({ id: "a", title: "A", symptoms: ["disk full"], status: "proposed", use_count: 9 });
    const b = mk({ id: "b", title: "B", symptoms: ["disk full"], use_count: 1 });
    const c = mk({ id: "c", title: "C", symptoms: ["disk full"], use_count: 5 });
    expect(rank("disk full", [a, b, c]).map((m) => m.entry.id)).toEqual(["c", "b", "a"]);
    const d = mk({ id: "d", title: "D", symptoms: ["disk full"], use_count: 5, last_used: "2026-02-01T00:00:00Z" });
    expect(rank("disk full", [c, d]).map((m) => m.entry.id)).toEqual(["d", "c"]);
  });
  it("respects limit", () => {
    const many = Array.from({ length: 8 }, (_, i) => mk({ id: `e${i}`, title: `E${i}`, symptoms: ["disk full"] }));
    expect(rank("disk full", many, { limit: 3 })).toHaveLength(3);
  });
});

describe("findDuplicates", () => {
  it("finds a repeat and ignores retired", () => {
    const cand = { title: "Port busy", symptoms: ["listen EADDRINUSE: address already in use :::8080"], cause: "", fix: "" };
    expect(findDuplicates(cand, all)[0]?.entry.id).toBe("port-in-use");
    expect(findDuplicates(cand, [{ ...port, status: "retired" }])).toEqual([]);
    expect(findDuplicates({ title: "Totally other", symptoms: ["segfault in libfoo"], cause: "", fix: "" }, all)).toEqual([]);
  });
});

describe("redact", () => {
  const kinds: [string, string, string][] = [
    ["private-key", "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----", "private-key"],
    ["aws", "key AKIA" + "IOSFODNN7EXAMPLE here", "aws-access-key"],
    ["github", "ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789", "github-token"],
    ["github-pat", "github_pat_" + "11ABCDEFG0abcdefghijklmnop", "github-token"],
    ["gitlab", "glpat-" + "abcdefghij1234567890", "gitlab-token"],
    ["slack", "xoxb-" + "1234567890-abcdefghij", "slack-token"],
    ["stripe", "sk_live_" + "abcdefghijklmnop1234", "stripe-key"],
    ["anthropic", "sk-ant-" + "api03-abcdefghijklmnop", "anthropic-key"],
    ["openai", "sk-" + "abcdefghijklmnopqrstuvwx", "openai-key"],
    ["google", "AIza" + "SyA" + "x1".repeat(16), "google-api-key"],
    ["npm", "npm_" + "abcdefghijklmnopqrstuvwxyz0123456789", "npm-token"],
    ["jwt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTYifQ.abcdefghijk", "jwt"],
    ["bearer", "Authorization: Bearer abcdefgh12345678", "bearer-token"],
    ["basic", "Authorization: Basic dXNlcjpwYXNzd29yZA==", "basic-auth"],
    ["email", "mail bob@example.com now", "email"],
  ];
  for (const [name, input, kind] of kinds) {
    it(`redacts ${name}`, () => {
      const r = redact(input);
      expect(r.redactions).toContain(kind);
      expect(r.text).toContain(`[REDACTED:${kind}]`);
      expect(r.refused).toBeUndefined();
    });
  }
  it("redacts assignment forms", () => {
    expect(redact("password=hunter2").text).toBe("password=[REDACTED:password]");
    expect(redact("DB_PASSWORD: s3cr3tvalue").text).toBe("DB_PASSWORD: [REDACTED:password]");
    expect(redact('{"api_key": "abc123def"}').text).toBe('{"api_key": "[REDACTED:api-key]"}');
    expect(redact("export SECRET_TOKEN='abc123'").text).toBe("export SECRET_TOKEN='[REDACTED:token]'");
    expect(redact("AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY").redactions).toContain("secret");
  });
  it("keeps scheme and host in connection strings", () => {
    const r = redact("postgres://admin:p4ss@db.internal:5432/app failed");
    expect(r.text).toBe("postgres://[REDACTED:connection-string]@db.internal:5432/app failed");
  });
  it("refuses an unknown high-entropy token and names only its ends", () => {
    const tok = "Zk9xQ2LmP7vTa8RbN3sYw1HcJ6dUe4GfXo5iKt0A";
    const r = redact(`value is ${tok} ok`);
    expect(r.refused).toMatch(/Zk9x\.\.\.Kt0A/);
    expect(r.refused).not.toContain(tok);
  });
  it("does not flag ordinary text", () => {
    for (const t of [
      "Error: Cannot find module 'left-pad' in the project",
      "token expired, please log in again",
      "ENOENT: no such file or directory, open C:\\Users\\bob\\AppData\\Local\\Temp\\some-long-folder-name\\file.txt",
      "id 123e4567-e89b-12d3-a456-426614174000 failed",
      "see /usr/local/lib/node_modules/some-package-with-a-long-name/dist/index.js",
      "ThisIsAVeryLongCamelCaseIdentifierNameForAClass",
      "git commit 9fceb02d0ae598e0123456789abcdef012345678",
    ]) {
      const r = redact(t);
      expect(r.refused, t).toBeUndefined();
      expect(r.text, t).toBe(t);
    }
  });
  it("leaves sha256 image digests alone (hashes, not secrets)", () => {
    const t = "image sha256:" + "a1b2c3d4".repeat(8);
    expect(redact(t)).toEqual({ text: t, redactions: [] });
  });
  it("redactEntry covers every field and merges kinds", () => {
    const r = redactEntry({ title: "t", symptoms: ["mail bob@example.com"], cause: "token=abcdef123", fix: "ok", notes: "ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789" });
    expect(r.redactions.sort()).toEqual(["email", "github-token", "token"]);
    expect(r.entry.symptoms[0]).toContain("[REDACTED:email]");
    expect(r.entry.notes).toContain("[REDACTED:github-token]");
  });
});

describe("entry", () => {
  const base: Entry = {
    id: "x",
    title: "Title: with colon",
    symptoms: ['Error: "quoted" # hash', "it's", "back\\slash", "- leading dash", "C:\\Users\\bob\\x.js", "plain text", "/regex.*/i", "multi\nline", "123", "null", "trail ", ""],
    tags: ["os:windows", "tool:npm", "x y"],
    status: "approved",
    created: "2026-01-01T00:00:00.000Z",
    last_used: "2026-02-02T00:00:00.000Z",
    use_count: 3,
    found_by: "person:Priya",
    versions: { node: "22.1.0", "a:b": "1" },
    merged_into: "other",
    cause: "Because.",
    fix: "```\nnpm i\n```\n\nThen retry.",
    notes: "## not a section? fine",
  };
  it("round-trips exactly", () => {
    const text = serializeEntry(base);
    const back = parseEntry(text);
    expect(back).toEqual({ ...base, notes: "## not a section? fine" } as Entry);
    expect(serializeEntry(back)).toBe(text);
  });
  it("round-trips an empty/minimal entry", () => {
    const e: Entry = { ...base, symptoms: [], tags: [], last_used: null, versions: undefined, merged_into: undefined, notes: "" };
    delete e.versions;
    delete e.merged_into;
    const text = serializeEntry(e);
    expect(text).toContain("symptoms: []");
    expect(parseEntry(text)).toEqual(e);
    expect(serializeEntry(parseEntry(text))).toBe(text);
  });
  it("is tolerant of CRLF, missing notes and extra blank lines", () => {
    const text = "---\r\nid: a\r\ntitle: T\r\nstatus: approved\r\nsymptoms:\r\n  - boom\r\n---\r\n\r\n\r\n## Cause\r\n\r\nwhy\r\n\r\n\r\n## Fix\r\n\r\ndo it\r\n";
    const e = parseEntry(text);
    expect(e).toMatchObject({ id: "a", title: "T", symptoms: ["boom"], cause: "why", fix: "do it", notes: "", use_count: 0, last_used: null });
  });
  it("throws clearly on missing id or title", () => {
    expect(() => parseEntry("---\ntitle: T\n---\n")).toThrow(/missing an id/);
    expect(() => parseEntry("---\nid: a\n---\n")).toThrow(/missing a title/);
    expect(() => parseEntry("no frontmatter")).toThrow(/frontmatter/);
  });
  it("slugifies", () => {
    expect(slugify("Port 3000: already in use!")).toBe("port-3000-already-in-use");
    expect(slugify("x".repeat(100))).toHaveLength(60);
    expect(slugify("???")).toBe("entry");
  });
});

describe("staleness", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  it("flags unused and major-version drift", () => {
    expect(staleness({ created: "2026-05-01T00:00:00Z", last_used: null }, now).stale).toBe(false);
    expect(staleness({ created: "2026-01-01T00:00:00Z", last_used: null }, now).reasons[0]).toMatch(/never used/);
    expect(staleness({ created: "2026-01-01T00:00:00Z", last_used: "2026-05-30T00:00:00Z" }, now).stale).toBe(false);
    const s = staleness({ created: "2026-05-30T00:00:00Z", last_used: null, versions: { node: "18.2.0" } }, now, { node: "22.1.0" });
    expect(s.stale).toBe(true);
    expect(staleness({ created: "2026-05-30T00:00:00Z", last_used: null, versions: { node: "22.0.0" } }, now, { node: "22.1.0" }).stale).toBe(false);
  });
});
