# dejafix architecture

Everything goes through `src/service.ts`; the MCP server, CLI, hook and (later) dashboard are thin
callers. Shared types live in `src/types.ts`.

## entry.ts
One entry = one Markdown file: YAML-subset frontmatter, then `## Cause`, `## Fix`, optional `## Notes`.
Hand-written parser/serializer (no YAML library). Strings are written plain only when they use boring
characters; anything else (colons followed by space, `#`, quotes, backslashes, leading `-`, numbers,
`null`) is double-quoted with `\\ \" \n \r \t` escapes. Output is stable, so
`serialize(parse(serialize(e))) === serialize(e)`. Parsing accepts CRLF, BOM, single-quoted strings,
missing Notes and extra blank lines; it throws on a missing id or title. Section headings inside code
fences are ignored.

## store.ts
`projectRoot(cwd)`: nearest ancestor with `.dejafix/`, else `.dejafix` beside the nearest `.git`, else under
cwd. `globalRoot()`: `$DEJAFIX_HOME` or `~/.dejafix`. `Store` reads/writes `<root>/<id>.md`
(atomic: temp file + rename), skips `README.md` and files that do not parse (collected in
`store.problems`), and keeps `log/lookups.jsonl` and `log/uses.jsonl`. Reading never creates a folder; a
missing root is empty. Logs are only appended where the root already exists. `ensureRoot` adds `log/`, a
`.gitignore` with `log/`, and a README.

## normalize.ts
`normalizeError` makes errors comparable across machines: ANSI stripped; URLs, paths (Windows, UNC,
POSIX, `~/`, `./`, `src/a.ts`), IPs, ports, times/dates/durations, UUIDs, long hex (needs a digit),
`pid N` are replaced by placeholders; `:12:5` removed; whitespace collapsed; lowercased. A path becomes
`<path>` whole, file name included. Error codes and HTTP statuses are kept. `errorLines` picks the lines
that look like errors (max 10, deduped after normalizing, stack frames skipped), falling back to the
first lines.

## match.ts
Each symptom (and the title, x0.9) is compared with the whole query and each error line. Scores: regex
symptom `/.../flags` on raw or normalized query = 1.0; containment (needs token weight >= 2) =
0.8 + 0.15 x length ratio; otherwise 0.6 x weighted token overlap (0.7 coverage + 0.3 Jaccard) + 0.4 x
trigram Dice. Token weights: placeholders 0.15, stopwords 0.2, error codes (`eaddrinuse`, `401`) 3,
others by length. Default minScore 0.35, limit 5. Ties: approved first, then use_count, then last_used.
Retired entries never match.

## redact.ts
Known secret shapes become `[REDACTED:<kind>]` (keys, tokens, JWTs, Bearer/Basic, `key=value` /
`key: value` / JSON / env assignments for password, secret, token, api key; connection strings keep
scheme and host; emails). Then any remaining token of 32+ chars with lower+upper+digit and Shannon entropy
above 4.0 sets `refused` (naming only its first and last 4 characters). Pure-hex strings (SHAs,
`sha256:` digests) are hashes: left alone. `redactEntry` runs over every text field.

## dedupe.ts, versions.ts
`findDuplicates` runs the candidate's symptoms and title through `rank` (threshold 0.6). `versions.ts`
asks known tools for `--version` (3 s, cached, failures skipped) and `staleness` flags entries unused for
90 days (or never used since creation) or found on a different major version.

## service.ts
`lookup` (approved only unless asked; logs a redacted, normalized query in each root that has entries),
`update` (redact every text field, refuse writes nothing; `log: false` on `lookup` skips the lookup log),
`propose`/`add` (redact, refuse, duplicate check unless `force`, then save), `recordUse`, `stats`, `stale`.

## server.ts, serve.ts
MCP over stdio, three one-line tools: `lookup`, `propose_fix`, `record_use`. `found_by` defaults to
`agent:<clientInfo.name>`.

## cli.ts, commands/, init.ts, hook.ts
`cli.ts` lazy-imports one module per subcommand. Commands are `run*Command(args, io)` returning an exit
code (`lookup`: 0 match, 2 none, 1 usage). `init.ts` is pure planning (snippets per platform, hook merge
into `.claude/settings.json`, idempotent); `initCommand.ts` shows the plan, asks once, applies it.
`hook.ts` handles Claude Code's PostToolUse JSON: only on failure, approved entries, limit 3, never throws.
`dashboardCommand.ts` runs the dashboard (see below).

## registry.ts
The per-user list of project folders, `<globalRoot()>/projects.json` (or `$DEJAFIX_REGISTRY`), entries
`{ id, name, root }` (`ProjectEntry` in types.ts): id = slug of the folder name + "-" + 6 hex of the sha1
of the path (case-folded on Windows), root = the folder holding `.dejafix/`. `registerProject` is
idempotent; `removeProject` (path or id) hides it in `<file>.hidden` until registered again;
`listProjects` skips folders whose `.dejafix` is gone (the file keeps them) and hidden ones. Writes are
temp file + rename; a missing or broken file is an empty list. `registerIfProject(projectDir)` never
throws and is what `dejafix init`, `dejafix dashboard` and the MCP server (`serve.ts`) call.

## Dashboard (src/dashboard/, dashboardCommand.ts)
`dejafix dashboard [--port n] [--no-open] [--global]` starts `startDashboard` (http.ts) on Node's `http`,
bound to 127.0.0.1 only (`dashboardHost`: `DEJAFIX_HOST` may name `::1`, or `0.0.0.0`/`::` only with
`DEJAFIX_CONTAINER=1`, which the Docker image sets; its port is published on the host's 127.0.0.1). Port 4660 or `DEJAFIX_PORT`, the next free one up to +10; `port: 0` for tests.
It serves `uiDir` (`dist/ui`; unknown non-/api paths get index.html so client routes work, traversal
falls back to index.html) and a JSON API. `views.ts` builds every view from `Service` as pure functions;
`routes.ts` is the route table (one file per area in `routes/`: info, summary, entries, search, stale);
`respond.ts` has json/body/token helpers; `watch.ts` the root watcher.
- Many projects: `projects.ts` (`ProjectsHub`) keeps one `Service` per project (lazy, cached; the project's
  `.dejafix` plus the shared global runbook). Every `/api` route takes an optional `?project=<id>`; without
  it the project the dashboard started in, else the first registered one, else a global-only Service.
  An unknown id answers 404 "No project ...". The registry is read on each request, so projects registered
  after start work at once. `GET /api/projects` -> `{ projects: [{ id, name, root, counts: { approved,
  proposed, retired, stale }, current }], global: { root, counts } }`; `POST /api/projects/remove`
  (`x-dejafix: remove`, body `{ id }`) takes one off the list. `/api/info` has `app`, `version`, `projectId`.
- Reuse: `dejafix dashboard` first asks `127.0.0.1:<port>/api/info` (`findRunningDashboard`, 1 s timeout;
  only `app: "dejafix"` counts, the port asked for or 4660..4670); if one answers it registers the project,
  prints/opens `<url>?project=<id>` and exits 0. Otherwise the next-free-port logic below applies.
- Routes: GET `/api/info`, `/api/summary`, `/api/entries`, `/api/entries/:scope/:id`, `/api/stale`,
  `/api/events` (SSE); POST `/api/entries` (add), `/api/entries/:scope/:id` (edit), `.../status`,
  `.../merge`, `/api/search`. `scope` query is project|global|all. Thrown "No ..." answers 404, other
  errors 400. Dashboard searches do not log lookups. Redaction and duplicate checks apply to add/edit.
- Security: the Host header must be localhost/127.0.0.1/[::1] with the server's port (else 403, DNS
  rebinding). Every POST needs `x-dejafix: <kind>` (add, edit, status, merge, search), the per-process
  token in `x-dejafix-token` (injected into index.html as `<meta name="dejafix-token">`, compared with
  timingSafeEqual) and a localhost Origin with the same port, else 403; JSON only (415), 64 KB max (413).
  `/api` answers are `cache-control: no-store`.
- Live updates: `/api/events` sends `event: hello`, then `event: change` with `{"scope":"project"|"global","project":"<id>"|"global"}`
  when a file in any registered project root, the global root or their `log/` changes (the registry is
  re-read every 3 s to watch projects registered later) (100 ms debounce; a missing root is polled every 2 s), and
  a `: ping` comment every 25 s. Tool version checks used by "stale" are cached per process (versions.ts).

## Dashboard page (src/ui/)
React 19, bundled by `scripts/build-ui.mjs` into `dist/ui` (app.js, styles.css, index.html, favicon.svg); no
network, fonts or CDNs. `src/ui` is type-checked by tsconfig.json but excluded from the published TS build.
- Pure modules (tested in `test/ui.test.ts`): `route.ts` (path + `?scope=` / `?text=` / `?symptom=`),
  `api.ts` (typed client; every POST sends `x-dejafix: <kind>` and the page token from
  `<meta name="dejafix-token">`; add/edit hand 409/422 back as results), `markdown.tsx` (React elements only,
  never raw HTML, links shown as text), `theme.ts` (`dejafix.theme` = system|light|dark, `<html data-theme>` =
  light|dark), `format.ts`.
- `live.ts`: one shared EventSource on `/api/events`, closed while the tab is hidden; `change` makes
  `useResource` (`useResource.ts`) fetch again quietly. The live dot is green when connected, red when lost.
- `App.tsx`: top bar (scope switch Project/Global/Both, search, live dot, theme), sidebar with counts, and
  client-side routing with `history.pushState` (the server answers index.html for any non-API path).
  `parts.tsx` holds the nav context and shared pieces; one file per page (`HomePage`, `ReviewPage`,
  `SearchPage`, `EntryPage`, `EntriesPage`, `AddPage`, `StalePage`, `ProjectsPage`). The selected project is
  `?project=` in the address (`route.ts`); `api.ts` adds it to every call (`setSelectedProject`), pages remount and
  resources refetch when it changes, and `live.ts` refreshes only for that project or `global`. `entryParts.tsx` is the edit form and
  the Cause/Fix/Notes view.
- Review keys (a, e, r) are handled by `ReviewPage` for the highlighted card; merging always sends the entry
  being folded in as `from` and the one that stays in the URL.
- `scripts/make-sample.mjs <folder> [global-folder]` writes a sample runbook (from `dist/`) for trying or screenshotting it.
- `scripts/screenshots.mjs` makes `docs/media/`: it builds a sample world (`scripts/lib/world.mjs`), serves it, drives a
  headless browser over the DevTools protocol (`lib/cdp.mjs`, `lib/dashboard.mjs`), draws a terminal for the CLI
  (`lib/terminal.mjs`) and calls the real MCP server for the agent flow. Every process of the world sees the user
  "Sam" (`lib/sample-user.mjs`), so no account name lands in a picture.

## Docker image (Dockerfile, .github/workflows/publish.yml)
Two-stage `node:22-alpine` build; runs `dist/cli.js` under tini as `node`, `DEJAFIX_HOME=/data` (a volume).
`publish.yml`'s `docker` job pushes `ghcr.io/racstan/dejafix` (and `rachitasthana/dejafix` when the
`DOCKERHUB_TOKEN` secret is set, with `docs/dockerhub.md` as its page) after npm on a release, or alone
from "Run workflow"; versions already published are skipped.
