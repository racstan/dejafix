// Writes a realistic sample runbook for trying the dashboard (and taking screenshots).
//   npm run build && node scripts/make-sample.mjs <folder> [global-folder]
// makes <folder>/.dejafix (the project runbook) and <folder>/global-home, or [global-folder] when given
// (use it as DEJAFIX_HOME), then
//   cd <folder> && DEJAFIX_HOME=<folder>/global-home node <repo>/dist/cli.js dashboard --no-open
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const target = process.argv[2];
if (!target) {
  console.error("Usage: node scripts/make-sample.mjs <folder>");
  process.exit(1);
}
const repo = fileURLToPath(new URL("..", import.meta.url));
const lib = (f) => import(pathToFileURL(join(repo, "dist", f)).href);
const { Store } = await lib("store.js");
const { Service } = await lib("service.js");
const { parseEntry, serializeEntry } = await lib("entry.js");
const { normalizeError } = await lib("normalize.js");

const root = resolve(target);
const projectDir = join(root, ".dejafix");
const globalDir = process.argv[3] ? resolve(process.argv[3]) : join(root, "global-home");
mkdirSync(root, { recursive: true });
const store = new Store({ projectDir, globalDir });
const service = new Service(store);

const DAY = 86_400_000;
const NOW = Date.now();
const ago = (days) => new Date(NOW - days * DAY).toISOString();

/** Creates the entry, then sets dates and use counts the way a runbook that has been in use for a while would have them. */
function make(scope, e, { created = 40, uses = [], last_used } = {}) {
  const saved = store.create(scope, { ...e, status: e.status ?? "approved" });
  const entry = parseEntry(readFileSync(saved.file, "utf8"));
  entry.created = ago(created);
  const worked = uses.filter((u) => u.worked);
  entry.use_count = worked.length;
  entry.last_used = last_used !== undefined ? last_used : worked.length ? ago(Math.min(...worked.map((u) => u.days))) : null;
  writeFileSync(saved.file, serializeEntry(entry));
  if (uses.length) {
    const lines = uses
      .sort((a, b) => b.days - a.days)
      .map((u) => JSON.stringify({ at: ago(u.days), id: saved.id, worked: u.worked, ...(u.by ? { by: u.by } : {}), ...(u.note ? { note: u.note } : {}) }));
    mkdirSync(join(store.dir(scope), "log"), { recursive: true });
    appendFileSync(join(store.dir(scope), "log", "uses.jsonl"), `${lines.join("\n")}\n`);
  }
  return saved;
}
const used = (days, worked = true, by = "agent:claude-code", note) => ({ days, worked, by, ...(note ? { note } : {}) });

// ---------- approved ----------
make("project", {
  title: "Port already in use (EADDRINUSE)",
  symptoms: ["Error: listen EADDRINUSE: address already in use", "EADDRINUSE: address already in use :::3000", "bind: address already in use"],
  tags: ["tool:node", "os:any"],
  found_by: "person:Priya",
  cause: "Another process, often a dev server you forgot to stop, is already listening on the port you asked for.",
  fix: [
    "Find what owns the port, then stop it (or pick another port).",
    "",
    "macOS / Linux:",
    "```sh",
    "lsof -i :3000",
    "kill <PID>",
    "```",
    "",
    "Windows (PowerShell):",
    "```powershell",
    "Get-NetTCPConnection -LocalPort 3000 | Select-Object OwningProcess",
    "Stop-Process -Id <PID>",
    "```",
  ].join("\n"),
  notes: "If the port is held by a Docker container, `docker ps` shows it. Stop the container instead of killing the process.",
}, { created: 58, uses: [used(1), used(2), used(4, true, "person:Priya"), used(9), used(13), used(20)] });

make("global", {
  title: "GitHub token expired: 401 Bad credentials",
  symptoms: ["remote: Invalid username or password.", "HTTP 401: Bad credentials (https://api.github.com/", "fatal: Authentication failed for 'https://github.com/"],
  tags: ["service:github", "tool:git"],
  found_by: "agent:claude-code",
  cause: "The personal access token (or the token stored by your credential helper) has expired or was revoked, so GitHub rejects it.",
  fix: [
    "1. Create a new token at github.com > Settings > Developer settings > Personal access tokens (give it the `repo` scope).",
    "2. Replace the stored one. With GitHub CLI: `gh auth login`. Otherwise remove the old entry from your credential helper and push again to be asked for the new token.",
    "3. If `GITHUB_TOKEN` or `GH_TOKEN` is set in your environment, update it there too: it wins over the stored login.",
  ].join("\n"),
  notes: "`gh auth status` shows which token is in use and whether it is valid.",
}, { created: 47, uses: [used(3), used(11), used(25, false, "agent:cursor", "The token was fine: the real problem was a stale GH_TOKEN in the shell")] });

make("global", {
  title: "Docker daemon is not running",
  symptoms: ["Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?", "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine", "Is the docker daemon running?"],
  tags: ["tool:docker"],
  found_by: "agent:claude-code",
  cause: "The Docker CLI is installed, but nothing is answering at the socket. Docker Desktop (or the docker service on Linux) is not started.",
  fix: [
    "- macOS / Windows: start Docker Desktop and wait until it says it is running, then retry.",
    "- Linux: `sudo systemctl start docker` (and `sudo systemctl enable docker` to start it on boot).",
    "- Linux permission denied instead? Add yourself to the group: `sudo usermod -aG docker $USER`, then log out and in.",
  ].join("\n"),
}, { created: 52, uses: [used(0), used(1, true, "person:Sam"), used(6), used(8), used(15), used(18), used(30)] });

make("global", {
  title: "PowerShell: && is not a valid statement separator",
  symptoms: ["The token '&&' is not a valid statement separator in this version.", "ParserError: The token '&&' is not a valid statement separator"],
  tags: ["os:windows", "tool:powershell"],
  found_by: "agent:claude-code",
  cause: "Windows PowerShell 5.1 does not support `&&` and `||` between commands. PowerShell 7 and later do.",
  fix: [
    "Use `;` to run commands one after another, or check the result yourself:",
    "```powershell",
    "npm run build; npm test",
    "npm run build; if ($?) { npm test }",
    "```",
    "Or install PowerShell 7 (`winget install Microsoft.PowerShell`) and run `pwsh`, where `npm run build && npm test` works.",
  ].join("\n"),
  notes: "`;` runs the second command even if the first failed. Use the `if ($?)` form when that matters.",
}, { created: 33, uses: [used(0), used(2), used(2, true, "agent:cursor"), used(5), used(7), used(12), used(14), used(16), used(21)] });

make("project", {
  title: "Postgres connection refused on port 5432",
  symptoms: ["Error: connect ECONNREFUSED 127.0.0.1:5432", "psql: error: connection to server at \"localhost\" (::1), port 5432 failed: Connection refused", "could not connect to server: Connection refused"],
  tags: ["service:postgres"],
  found_by: "person:Sam",
  cause: "Nothing is listening on 5432: the database is not running, or it listens on a different port or host than the app expects.",
  fix: [
    "1. Start it. With this repo's compose file: `docker compose up -d db`. Installed locally: `pg_ctl start` or `brew services start postgresql`.",
    "2. Check it is up: `pg_isready -h localhost -p 5432`.",
    "3. Still refused? Compare `DATABASE_URL` in `.env` with the port the container publishes (`docker compose ps`).",
  ].join("\n"),
  notes: "On a machine with two Postgres versions installed, the second one often takes port 5433.",
}, { created: 44, uses: [used(1), used(3), used(10, false, "agent:claude-code", "Container was up; the app used the wrong DATABASE_URL"), used(17)] });

make("project", {
  title: "npm ERESOLVE: unable to resolve dependency tree",
  symptoms: ["npm ERR! code ERESOLVE", "npm error ERESOLVE unable to resolve dependency tree", "Could not resolve dependency: peer react@\"^17.0.0\""],
  tags: ["tool:npm"],
  found_by: "agent:claude-code",
  cause: "Two packages ask for versions of a shared dependency (a peer dependency) that cannot both be satisfied.",
  fix: [
    "1. Read which package wants which version in the error. Often upgrading that one package fixes it: `npm install <pkg>@latest`.",
    "2. If the package has no newer release and you have tested it works, install while accepting the mismatch: `npm install --legacy-peer-deps`.",
    "3. To make it stick for the team, add `legacy-peer-deps=true` to the project's `.npmrc`.",
  ].join("\n"),
  notes: "`--force` also works but replaces versions silently. Prefer `--legacy-peer-deps`.",
}, { created: 36, uses: [used(0), used(2), used(5), used(6), used(13)] });

make("project", {
  title: "git: Unable to create index.lock, File exists",
  symptoms: ["fatal: Unable to create '.git/index.lock': File exists.", "Another git process seems to be running in this repository"],
  tags: ["tool:git"],
  found_by: "person:Priya",
  cause: "A git command was interrupted (or is still running in an editor or another terminal) and left its lock file behind.",
  fix: [
    "First make sure no git process is really running (close other terminals or IDE git windows). Then remove the lock:",
    "```sh",
    "rm -f .git/index.lock",
    "```",
    "On Windows PowerShell: `Remove-Item .git\\index.lock`.",
  ].join("\n"),
}, { created: 29, uses: [used(4), used(19)] });

make("global", {
  title: "Windows: path too long (260 characters)",
  symptoms: ["ENAMETOOLONG: name too long", "fatal: cannot create directory at 'node_modules': Filename too long", "error: unable to create file: Filename too long"],
  tags: ["os:windows", "tool:git"],
  found_by: "agent:cursor",
  cause: "Windows limits full paths to 260 characters unless long paths are switched on, and git has its own switch.",
  fix: [
    "Turn on git's long path support:",
    "```powershell",
    "git config --global core.longpaths true",
    "```",
    "And Windows' (needs an administrator PowerShell, then restart the terminal):",
    "```powershell",
    "New-ItemProperty -Path \"HKLM:\\SYSTEM\\CurrentControlSet\\Control\\FileSystem\" -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force",
    "```",
    "Also: clone into a short folder such as `C:\\src` rather than a deep one.",
  ].join("\n"),
}, { created: 21, uses: [used(6), used(12)] });

make("project", {
  title: "Python: ModuleNotFoundError although the package is installed",
  symptoms: ["ModuleNotFoundError: No module named 'requests'", "ModuleNotFoundError: No module named"],
  tags: ["tool:python"],
  found_by: "agent:claude-code",
  cause: "The package was installed into a different Python than the one running the script, usually because the virtual environment is not activated.",
  fix: [
    "1. Activate the project's environment: `source .venv/bin/activate` (Windows: `.venv\\Scripts\\Activate.ps1`).",
    "2. Check `python -c \"import sys; print(sys.executable)\"` points inside `.venv`.",
    "3. Install with the same interpreter: `python -m pip install -r requirements.txt`.",
  ].join("\n"),
  notes: "Always prefer `python -m pip` over bare `pip`: it cannot pick a different Python.",
}, { created: 26, uses: [used(1), used(7), used(8), used(22)] });

make("global", {
  title: "SSL: self-signed certificate in certificate chain",
  symptoms: ["Error: self-signed certificate in certificate chain", "SELF_SIGNED_CERT_IN_CHAIN", "unable to get local issuer certificate"],
  tags: ["service:tls", "tool:node"],
  found_by: "person:Sam",
  cause: "A company proxy (or antivirus) re-signs HTTPS traffic with its own certificate, which Node, npm, pip and git do not trust by default.",
  fix: [
    "Give the tools the company's root certificate (ask IT for the `.pem`):",
    "```sh",
    "export NODE_EXTRA_CA_CERTS=/path/to/company-root.pem",
    "npm config set cafile /path/to/company-root.pem",
    "git config --global http.sslCAInfo /path/to/company-root.pem",
    "```",
  ].join("\n"),
  notes: "Do not set `NODE_TLS_REJECT_UNAUTHORIZED=0` or `strict-ssl false`: it turns off checking for every connection.",
}, { created: 38, uses: [used(2), used(9), used(27)] });

// ---------- stale (approved, but old or from another tool version) ----------
make("project", {
  title: "Webpack on Node 17+: error:0308010C digital envelope routines::unsupported",
  symptoms: ["Error: error:0308010C:digital envelope routines::unsupported", "ERR_OSSL_EVP_UNSUPPORTED"],
  tags: ["tool:node", "tool:webpack"],
  found_by: "person:Priya",
  versions: { node: "14.21.3" },
  cause: "Node 17 and later use OpenSSL 3, which dropped the MD4 hash that old webpack 4 builds rely on.",
  fix: "Upgrade to webpack 5 if you can. As a stop-gap, run the build with `NODE_OPTIONS=--openssl-legacy-provider npm run build`.",
}, { created: 210, uses: [used(180), used(172), used(150)] });

make("global", {
  title: "Yarn 1: There appears to be trouble with your network connection",
  symptoms: ["info There appears to be trouble with your network connection. Retrying...", "error An unexpected error occurred: \"https://registry.yarnpkg.com/"],
  tags: ["tool:yarn"],
  found_by: "agent:cursor",
  cause: "Yarn 1 timed out talking to the registry: a slow connection, a proxy, or registry hiccups.",
  fix: "Retry with a longer timeout: `yarn install --network-timeout 100000`. Behind a proxy, set `yarn config set proxy <url>`.",
}, { created: 165, uses: [] });

// ---------- waiting for review ----------
const proposedAt = (hours) => {
  const saved = store.list("all").find((x) => x.title === hours.title);
  const entry = parseEntry(readFileSync(saved.file, "utf8"));
  entry.created = new Date(NOW - hours.h * 3_600_000).toISOString();
  writeFileSync(saved.file, serializeEntry(entry));
};

store.create("project", {
  title: "Vite dev server: Port 3000 is already in use",
  symptoms: ["Error: Port 3000 is already in use", "Port 5173 is in use, trying another one..."],
  tags: ["tool:vite", "tool:node"],
  found_by: "agent:claude-code",
  status: "proposed",
  cause: "A previous `vite` (or `next dev`) process is still running and holds the port. Vite normally picks the next free port, but fails when `--strictPort` is set.",
  fix: "Stop the old dev server (check your other terminals), or free the port: `npx kill-port 3000`. To let Vite pick another port, remove `strictPort: true` from `vite.config.ts`.",
  notes: "Looks like the existing EADDRINUSE entry. Maybe merge them.",
});
proposedAt({ title: "Vite dev server: Port 3000 is already in use", h: 3 });

store.create("project", {
  title: "Jest: Cannot find module '@/...' (path alias)",
  symptoms: ["Cannot find module '@/lib/db' from 'src/app.test.ts'", "Configuration error: Could not locate module @/components mapped as"],
  tags: ["tool:jest", "tool:typescript"],
  found_by: "agent:cursor",
  status: "proposed",
  cause: "`tsconfig.json` has a `paths` alias (`@/*`), but Jest does not read it, so it cannot resolve imports that use the alias.",
  fix: [
    "Mirror the alias in the Jest config:",
    "```js",
    "// jest.config.js",
    "module.exports = {",
    "  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },",
    "};",
    "```",
  ].join("\n"),
});
proposedAt({ title: "Jest: Cannot find module '@/...' (path alias)", h: 27 });

store.create("global", {
  title: "Next.js: Hydration failed because the initial UI does not match",
  symptoms: ["Error: Hydration failed because the initial UI does not match what was rendered on the server.", "Warning: Text content did not match. Server:"],
  tags: ["tool:nextjs", "tool:react"],
  found_by: "person:Priya",
  status: "proposed",
  cause: "The HTML the server rendered differs from what React renders in the browser: usually `Date.now()`, `Math.random()`, `window` checks or invalid HTML nesting (a `<div>` inside a `<p>`).",
  fix: "Make the first render identical on both sides. Move browser-only values into `useEffect`, or load the component with `next/dynamic` and `{ ssr: false }`. Check the console diff for the exact node.",
});
proposedAt({ title: "Next.js: Hydration failed because the initial UI does not match", h: 52 });

// ---------- retired ----------
make("project", {
  title: "Old internal npm mirror returns 503",
  symptoms: ["npm ERR! 503 Service Unavailable - GET https://npm-mirror.internal.example/", "npm error code E503"],
  tags: ["tool:npm"],
  found_by: "person:Sam",
  status: "retired",
  cause: "The internal mirror was overloaded.",
  fix: "Retry later. (The mirror was switched off; use the public registry now.)",
  notes: "Retired: the mirror no longer exists.",
}, { created: 120, uses: [used(100), used(95)] });

// ---------- lookups over the past week (results come from the real matcher) ----------
const lookups = [
  [0.1, "mcp", "Error: listen EADDRINUSE: address already in use :::3000\n    at Server.setupListenHandle [as _listen2] (node:net:1817:16)"],
  [0.2, "hook", "ERESOLVE unable to resolve dependency tree\nnpm error Found: react@18.3.1"],
  [0.4, "mcp", "The token '&&' is not a valid statement separator in this version.\nAt line:1 char:19"],
  [0.5, "mcp", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?"],
  [0.9, "cli", "psql: error: connection to server at \"localhost\" (::1), port 5432 failed: Connection refused"],
  [1.1, "mcp", "Error: ENOSPC: no space left on device, write"],
  [1.2, "hook", "fatal: Unable to create '/home/dev/app/.git/index.lock': File exists."],
  [1.6, "mcp", "ModuleNotFoundError: No module named 'pandas'"],
  [1.8, "mcp", "error: RPC failed; HTTP 408 curl 22 The requested URL returned error: 408"],
  [2.0, "mcp", "Error: listen EADDRINUSE: address already in use :::8080"],
  [2.2, "hook", "TypeError: Cannot read properties of undefined (reading 'map')\n    at renderList (src/List.tsx:14:22)"],
  [2.5, "mcp", "Error: self-signed certificate in certificate chain"],
  [2.8, "mcp", "The token '&&' is not a valid statement separator in this version."],
  [3.0, "cli", "ERESOLVE unable to resolve dependency tree"],
  [3.1, "mcp", "Error: ENOSPC: no space left on device, write"],
  [3.4, "mcp", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock."],
  [3.9, "dashboard", "HTTP 401: Bad credentials (https://api.github.com/user)"],
  [4.2, "mcp", "fatal: Filename too long\nerror: unable to create file src/very/deep/path/component.ts"],
  [4.5, "hook", "Error: connect ECONNREFUSED 127.0.0.1:5432"],
  [4.8, "mcp", "Error: ENOSPC: no space left on device, write"],
  [5.0, "mcp", "Error: listen EADDRINUSE: address already in use 127.0.0.1:3000"],
  [5.3, "mcp", "error TS2307: Cannot find module './generated/schema' or its corresponding type declarations."],
  [5.6, "hook", "ModuleNotFoundError: No module named 'requests'"],
  [6.0, "mcp", "The token '&&' is not a valid statement separator in this version."],
  [6.3, "mcp", "Error: ENOSPC: no space left on device, write"],
  [6.6, "cli", "Error: self-signed certificate in certificate chain\n    at TLSSocket.onConnectSecure"],
  [6.8, "mcp", "error TS2307: Cannot find module './generated/schema' or its corresponding type declarations."],
  [8.5, "mcp", "Error: listen EADDRINUSE: address already in use :::3000"],
  [12, "mcp", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock."],
];
let matched = 0;
for (const [days, via, raw] of lookups) {
  const hits = service.lookup(raw, { via, includeProposed: false, scope: "all", limit: 3, log: false });
  const event = { at: ago(days), query: normalizeError(raw).slice(0, 300), results: hits.map((h) => h.entry.id), via };
  if (hits.length) matched++;
  // a lookup is logged in the root that answered it (the project's, when nothing answered)
  const scope = hits[0]?.entry.scope ?? "project";
  store.logLookup(scope, event);
}
console.log(`Sample runbook written to ${root}`);
console.log(`  project: ${store.list("project").length} entries, global: ${store.list("global").length} entries, lookups: ${lookups.length} (${matched} answered)`);
console.log(`Run it:\n  cd "${root}"\n  DEJAFIX_HOME="${globalDir}" node ${join(repo, "dist", "cli.js")} dashboard --no-open --port 4895`);
