// The sample world the media is made from: three projects (acme-shop from make-sample.mjs, billing-api and
// docs-site filled through the real CLI) sharing one global runbook, all under one folder that holds no
// personal paths. `snapshot()` / `restore()` put the runbooks back between recordings without deleting
// the folders the running dashboard watches.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const repo = fileURLToPath(new URL("../..", import.meta.url));
export const cliPath = join(repo, "dist", "cli.js");

export function makeWorld(root) {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  mkdirSync(root, { recursive: true });
  const home = join(root, "global-home");
  // every process sees the user "Sam" (see sample-user.mjs)
  const preload = `--import=${pathToFileURL(join(repo, "scripts", "lib", "sample-user.mjs")).href}`;
  const env = { ...process.env, DEJAFIX_HOME: home, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} ${preload}`.trim() };
  delete env.DEJAFIX_REGISTRY;
  const node = (args, cwd) => {
    const r = spawnSync(process.execPath, args, { cwd, env, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`${args.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  node([join(repo, "scripts", "make-sample.mjs"), join(root, "acme-shop"), home], repo);
  const cli = (cwd, ...args) => node([cliPath, ...args], cwd);
  const add = (cwd, approve, title, symptoms, cause, fix, tags) =>
    cli(cwd, "add", ...(approve ? ["--approve"] : []), "--title", title, ...symptoms.flatMap((s) => ["--symptom", s]), "--cause", cause, "--fix", fix, ...tags.flatMap((t) => ["--tag", t]));

  const billing = join(root, "billing-api");
  mkdirSync(billing);
  cli(billing, "init", "--yes");
  add(billing, true, "Stripe webhook: No signatures found matching the expected signature", ["No signatures found matching the expected signature for payload"], "The raw request body was parsed as JSON before Stripe checked the signature.", "Mount `express.raw({ type: 'application/json' })` on the webhook route, before `express.json()`.", ["service:stripe", "tool:express"]);
  add(billing, true, "Prisma: Can't reach database server", ["Can't reach database server at `localhost`:`5432`", "P1001"], "Postgres is not running, or DATABASE_URL points to the wrong host.", "Start the database (`docker compose up -d db`) and check DATABASE_URL in .env.", ["tool:prisma", "service:postgres"]);
  add(billing, true, "Prisma: failed migration blocks migrate deploy", ["Error: P3009 migrate found failed migrations in the target database"], "A migration failed halfway and is still marked as started.", "Fix the migration, then `npx prisma migrate resolve --rolled-back <name>`.", ["tool:prisma"]);
  add(billing, false, "Redis: ECONNREFUSED 127.0.0.1:6379", ["Error: connect ECONNREFUSED 127.0.0.1:6379"], "Redis is not running locally.", "Start it: `docker run -d -p 6379:6379 redis:7`.", ["service:redis"]);
  add(billing, false, "Rate limited by the payments sandbox (429)", ["429 Too Many Requests"], "Tests hit the sandbox API in parallel.", "Run the payment tests with `--runInBand`, or mock the client.", ["service:stripe"]);

  const docs = join(root, "docs-site");
  mkdirSync(docs);
  cli(docs, "init", "--yes");
  add(docs, true, "Docusaurus: broken links found", ["Error: Docusaurus found broken links!"], "A page links to a doc that was renamed or moved.", "Fix the link, or set `onBrokenLinks: 'warn'` while you move pages.", ["tool:docusaurus"]);
  add(docs, true, "Out of memory while building the site", ["FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory"], "Node's default heap is too small for the full build.", "Give Node a bigger heap: raise max-old-space-size (for example to 4096) in NODE_OPTIONS before the build.", ["tool:node"]);

  // the dashboard registers acme-shop when it starts there; register it now so the list order is stable
  cli(join(root, "acme-shop"), "init", "--yes");
  return { root, home, env, projects: { acme: join(root, "acme-shop"), billing, docs } };
}

const walk = (dir) =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : [p];
      })
    : [];

export function snapshot(world) {
  const files = new Map();
  for (const p of walk(world.root)) files.set(relative(world.root, p), readFileSync(p));
  return files;
}

export function restore(world, snap) {
  for (const p of walk(world.root)) if (!snap.has(relative(world.root, p))) rmSync(p, { force: true });
  for (const [rel, data] of snap) {
    const p = join(world.root, rel);
    if (!existsSync(p) || !readFileSync(p).equals(data)) {
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, data);
    }
  }
}
