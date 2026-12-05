// Makes the README and docs media: dashboard screenshots, GIFs of the dashboard, the CLI and an agent's
// MCP calls, and MP4 versions of the longer ones. It builds a sample world in a folder of its own (three
// projects sharing a global runbook), starts a dashboard on it, and drives a headless Edge or Chrome
// through the DevTools protocol, so it needs no extra packages. GIFs and videos need ffmpeg on PATH.
// A development tool only; not shipped.
//
//   npm run build
//   node scripts/screenshots.mjs [out=docs/media] [--world <folder>] [--only stills,dashboard,cli,agent]
//
// The world folder defaults to <os temp>/dejafix-media; pick one whose path shows nothing personal
// (for example C:\temp\dejafix-media), since paths appear in the shots. It is deleted and rebuilt.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { openBrowser, recorder, sleep } from "./lib/cdp.mjs";
import { dashboard } from "./lib/dashboard.mjs";
import { TERMINAL_CSS, terminal, terminalPage } from "./lib/terminal.mjs";
import { cliPath, makeWorld, restore, snapshot } from "./lib/world.mjs";

const { values: opts, positionals } = parseArgs({ allowPositionals: true, options: { world: { type: "string" }, only: { type: "string" } } });
const out = resolve(positionals[0] ?? "docs/media");
mkdirSync(out, { recursive: true });
const parts = new Set((opts.only ?? "stills,dashboard,cli,agent").split(","));
/** A dashboard GIF runs with --only dashboard or with its own name (demo, review, add-edit, projects). */
const want = (name) => parts.has("dashboard") || parts.has(name);
const W = 1400;
const H = 900;

console.log("Sample world:");
const world = makeWorld(resolve(opts.world ?? join(tmpdir(), "dejafix-media")));
const snap = snapshot(world);
console.log(`  ${world.root}`);

// the dashboard, started in acme-shop on a free port
const server = spawn(process.execPath, [cliPath, "dashboard", "--no-open", "--port", "0"], { cwd: world.projects.acme, env: world.env, stdio: ["ignore", "pipe", "inherit"] });
const base = await new Promise((done, fail) => {
  let text = "";
  server.stdout.on("data", (d) => {
    text += d;
    const m = /Dashboard: (http:\/\/[^/\s]+)/.exec(text);
    if (m) done(m[1]);
  });
  server.on("exit", () => fail(new Error(`The dashboard stopped:\n${text}`)));
});
console.log(`  dashboard ${base}`);

const page = await openBrowser({ width: W, height: H });
const d = dashboard(page, base);
const shot = async (file) => {
  writeFileSync(join(out, file), await page.screenshot());
  console.log(`  ${file}`);
};
/** Puts the runbooks back as they were and opens a page in a known state. */
const fresh = async (path, { theme = "light", collapsed = false } = {}) => {
  restore(world, snap);
  await sleep(400);
  await d.go("/", 100);
  await d.theme(theme);
  await d.sidebar(collapsed);
  await d.go(path);
};

const ERROR = `> my-app@1.0.0 dev
> vite

error when starting dev server:
Error: listen EADDRINUSE: address already in use 127.0.0.1:5173
    at Server.setupListenHandle [as _listen2] (node:net:1872:16)
    at listenInCluster (node:net:1920:12)`;

try {
  if (parts.has("stills")) await stills();
  if (["dashboard", "demo", "review", "add-edit", "projects"].some((p) => parts.has(p))) await dashboardGifs();
  if (parts.has("cli")) await cliGifs();
  if (parts.has("agent")) await agentFlow();
} finally {
  await page.close();
  server.kill();
  restore(world, snap);
}

async function stills() {
  console.log("Screenshots:");
  await fresh("/");
  await shot("home.png");
  await d.go("/review");
  await shot("review.png");
  await d.go(`/search?text=${encodeURIComponent(ERROR)}`, 1400);
  await shot("search.png");
  await d.go("/entry/project/port-already-in-use-eaddrinuse");
  await shot("entry.png");
  await d.go("/stale");
  await shot("stale.png");
  await d.go("/projects");
  await shot("projects.png");
  await d.go("/add");
  await d.set(".form input:not([type])", "Webpack: Module not found: Can't resolve 'fs'");
  await d.set(".form textarea", "Module not found: Error: Can't resolve 'fs' in '/app/node_modules/dotenv/lib'", 0);
  await d.set(".form textarea", "Webpack 5 no longer bundles Node's built-in modules for the browser, and a browser bundle imports a package that needs `fs`.", 1);
  await d.set(".form textarea", "Keep the package on the server side. If it is only a fallback, add to `webpack.config.js`:\n\n```js\nresolve: { fallback: { fs: false } }\n```", 2);
  await d.set(".form input:not([type])", "tool:webpack, tool:node", 1);
  await page.evaluate(`document.activeElement.blur(); document.querySelector(".main").scrollTop = 0; scrollTo(0, 0)`);
  await sleep(300);
  await shot("add.png");
  await fresh("/", { collapsed: true });
  await shot("sidebar-collapsed.png");
  await fresh("/review", { theme: "dark" });
  await shot("dark.png");
  await d.go("/");
  await shot("dark-home.png");

  // the phone layout: three screens side by side
  const phones = [];
  await page.size(390, 844, true, 2);
  await fresh("/");
  phones.push(await page.screenshot());
  await d.click(null, ".menu-btn-phone");
  await sleep(700);
  await d.hidePointer();
  await sleep(300);
  phones.push(await page.screenshot());
  await d.key("Escape");
  await d.go("/review");
  phones.push(await page.screenshot());
  await page.size(1280, 960, false, 1.5);
  const img = (png) => `<img src="data:image/png;base64,${png.toString("base64")}">`;
  await page.html(`<!doctype html><html><body style="margin:0;height:100vh;display:flex;gap:44px;align-items:center;justify-content:center;background:#ecebe7">
    <style>img{width:330px;border-radius:34px;border:10px solid #151515;box-shadow:0 14px 34px rgba(0,0,0,.22)}</style>${phones.map(img).join("")}</body></html>`);
  await sleep(500);
  await shot("mobile.png");
  await page.size(W, H);
}

async function dashboardGifs() {
  console.log("Dashboard GIFs:");
  // the hero: an error goes in, the team's fix comes out, a proposed fix gets approved
  if (want("demo")) {
    await fresh("/");
    const rec = recorder(page, "demo");
    await rec.hold(2.2);
    await d.click(rec, "#top-search");
    await d.type(rec, "#top-search", "Error: listen EADDRINUSE: address already in use 127.0.0.1:5173", { step: 4 });
    await rec.hold(1.2);
    await page.evaluate(`document.querySelector("#top-search").form.requestSubmit()`);
    await sleep(300);
    await d.ready();
    await sleep(500);
    await rec.hold(4.5);
    await d.click(rec, ".sidebar a", "Review queue");
    await sleep(300);
    await d.ready();
    await sleep(500);
    await rec.hold(2.5);
    await d.click(rec, ".review-actions button", "Approve");
    await rec.burst(1300);
    await rec.hold(2);
    await d.click(rec, ".sidebar a", "Home");
    await sleep(300);
    await d.ready();
    await sleep(500);
    await rec.hold(3);
    rec.encode(out, { width: 1000, mp4: true });
  }

  // the review queue: approve one, merge a near-duplicate into the entry it repeats
  if (want("review")) {
    await fresh("/review");
    const rec = recorder(page, "review");
    await rec.hold(2.5);
    const titles = await d.ev(`[...document.querySelectorAll(".review-title")].map((t) => t.textContent)`);
    const jest = titles.findIndex((t) => t.startsWith("Jest"));
    await d.click(rec, `.review-list > :nth-child(${jest + 1}) .review-actions button`, "Approve");
    await rec.burst(1300);
    await rec.hold(1.2);
    await d.click(rec, "button", "Merge into that one");
    await rec.burst(500);
    await rec.hold(2.2);
    await d.click(rec, ".inline-confirm button", "Merge");
    await rec.burst(1300);
    await rec.hold(2.5);
    await d.click(rec, ".sidebar a", "All fixes");
    await sleep(300);
    await d.ready();
    await d.type(rec, "#entry-filter", "port", { step: 1 });
    await sleep(500);
    await rec.hold(3);
    rec.encode(out, { width: 1000 });
  }

  // add a fix by hand, then edit it
  if (want("add-edit")) {
    await fresh("/add");
    const rec = recorder(page, "add-edit");
    await rec.hold(1.5);
    await d.point(rec, ".form input:not([type])");
    await d.type(rec, ".form input:not([type])", "Webpack: Module not found: Can't resolve 'fs'", { step: 3 });
    await d.type(rec, ".form textarea", "Module not found: Error: Can't resolve 'fs' in '/app/node_modules/dotenv/lib'", { step: 5 });
    await d.set(".form textarea", "Webpack 5 no longer bundles Node's built-in modules for the browser.", 1);
    await d.set(".form textarea", "Keep the package on the server side, or add `resolve: { fallback: { fs: false } }` to `webpack.config.js`.", 2);
    await rec.hold(1.5);
    await d.click(rec, ".form button[type=submit]");
    await sleep(800);
    await d.ready();
    await sleep(400);
    await rec.hold(2.5);
    await d.click(rec, ".page button", "Edit");
    await sleep(400);
    await rec.hold(1);
    const fixIndex = await d.ev(`[...document.querySelectorAll(".edit-form textarea")].findIndex((t) => t.value.startsWith("Keep the package"))`);
    await d.point(rec, `.edit-form textarea:nth-of-type(1)`);
    await d.type(rec, ".edit-form textarea", "Keep the package on the server side, or add `resolve: { fallback: { fs: false } }` to `webpack.config.js`. Next.js: import it only in server code.", { index: fixIndex, step: 6 });
    await rec.hold(1);
    await d.click(rec, ".edit-form button[type=submit]");
    await sleep(900);
    await rec.hold(3);
    rec.encode(out, { width: 1000 });
  }

  // several projects: All projects, open one, switch from the top bar, fold the sidebar, go dark
  if (want("projects")) {
    await fresh("/projects");
    const rec = recorder(page, "projects");
    await rec.hold(2.5);
    await d.click(rec, `.project-card[aria-label="billing-api"] .card-actions a`, "Open");
    await sleep(300);
    await d.ready();
    await sleep(400);
    await rec.hold(2.2);
    await d.click(rec, ".project-btn");
    await sleep(300);
    await rec.hold(1.6);
    await d.click(rec, ".project-list .project", "docs-site");
    await sleep(300);
    await d.ready();
    await sleep(400);
    await rec.hold(2);
    await d.point(rec, ".side-toggle");
    await d.key("[");
    await rec.burst(700);
    await rec.hold(1.6);
    await d.key("[");
    await rec.burst(700);
    await rec.hold(1);
    await d.click(rec, `button[title^="Theme:"]`);
    await rec.burst(500);
    await rec.hold(2.5);
    rec.encode(out, { width: 1000 });
  }
}

async function cliGifs() {
  console.log("CLI GIFs:");
  const TW = 1000;
  const TH = 620;
  const scene = async (name, title, cwd, body, th = TH) => {
    restore(world, snap);
    await page.size(TW, th);
    await page.html(terminalPage({ title, width: TW, height: th }));
    await sleep(300);
    const rec = recorder(page, name);
    const t = terminal(page, rec, { prompt: `${title.split(" ")[0]} $`, env: world.env, cwd });
    await body(t, rec);
    rec.encode(out, { width: 820, colors: 64 });
  };
  const newApp = join(world.root, "new-app");
  mkdirSync(newApp, { recursive: true });

  await scene("cli-init", "new-app — dejafix init", newApp, async (t) => {
    await t.run("npx dejafix init", ["init"], { answers: [[/Go ahead\? \[y\/N\] $/, "y"]], after: 4 });
  }, 800);
  await scene("cli-lookup", "acme-shop — dejafix lookup", world.projects.acme, async (t) => {
    await t.run("npm run dev 2>&1 | npx dejafix lookup", ["lookup"], { input: ERROR, after: 4.5 });
  });
  await scene("cli-add", "billing-api — dejafix add", world.projects.billing, async (t) => {
    await t.run("npx dejafix add", ["add"], {
      answers: [
        [/Title.*: $/, "Webhook test: stripe CLI not logged in"],
        [/Symptom 1.*: $/, "Error: You have not configured API keys yet"],
        [/Symptom 2.*: $/, ""],
        [/Cause: $/, "The stripe CLI on this machine was never logged in."],
        [/Fix.*: $/, "Run `stripe login` once, then `stripe listen --forward-to localhost:4000/webhooks`."],
        [/Notes.*: $/, ""],
        [/Tags.*: $/, "service:stripe"],
      ],
      after: 3.5,
    });
  });
  await scene("cli-review", "billing-api — dejafix review", world.projects.billing, async (t) => {
    await t.run("npx dejafix review", ["review"], {
      answers: [
        [/\[q\]uit: $/, "a"],
        [/\[q\]uit: $/, "s"],
        [/\[q\]uit: $/, "q"],
      ],
      after: 3.5,
    });
  });
  await scene("cli-stats", "acme-shop — dejafix stats", world.projects.acme, async (t) => {
    await t.run("npx dejafix stats", ["stats"], { after: 6 });
  }, 1120);
  await page.size(W, H);
}

async function agentFlow() {
  console.log("Agent flow:");
  restore(world, snap);
  await d.go("/", 100);
  await d.theme("light");
  await d.sidebar(false);
  const AW = 1680;
  const AH = 940;
  await page.size(AW, AH);
  await page.html(`<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; height: 100%; background: #ecebe7; font-family: "Segoe UI", system-ui, sans-serif; }
    body { display: grid; grid-template-columns: 560px 1fr; grid-template-rows: 58px 1fr; gap: 0 16px; padding: 0 16px 16px; box-sizing: border-box; }
    .cap { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; font-size: 19px; color: #151515; }
    .cap b { display: inline-grid; place-items: center; width: 30px; height: 30px; border-radius: 50%; background: #151515; color: #fff; font-size: 15px; }
    ${TERMINAL_CSS}
    .term { height: 100%; }
    .term pre { font-size: 14px; }
    .tool { color: #c3a6ff; } .ok { color: #7ec699; } .bad { color: #ff8f8f; }
    .res { display: block; border-left: 2px solid #3a3f45; padding-left: 12px; margin: 2px 0 6px; color: #b5bbc2; }
    iframe { width: 100%; height: 100%; border: 0; border-radius: 10px; background: #fff; box-shadow: 0 10px 30px rgba(0,0,0,.18); }
  </style></head><body>
    <div class="cap" id="cap"></div>
    <div class="term"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="t">An AI agent working in acme-shop</span></div>
      <div class="screen" id="screen"><pre id="out"></pre></div></div>
    <iframe src="${base}/review"></iframe>
    <script>
      const out = document.getElementById("out"), screen = document.getElementById("screen");
      window.TERM = {
        add(html) { out.querySelector(".cur")?.remove(); out.insertAdjacentHTML("beforeend", html); screen.scrollTop = screen.scrollHeight; },
        cursor() { out.querySelector(".cur")?.remove(); out.insertAdjacentHTML("beforeend", '<span class="cur"></span>'); },
        cap(n, text) { document.getElementById("cap").innerHTML = "<b>" + n + "</b>" + text; },
      };
    </script></body></html>`, `${base}/`);
  await sleep(1500);
  const ctx = await page.childContext();
  const frame = dashboard(page, base, ctx);
  await frame.ready();
  await sleep(600);

  const client = new Client({ name: "media-agent", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [cliPath], cwd: world.projects.acme, env: world.env, stderr: "ignore" }));
  const call = async (name, args) => {
    const r = await client.callTool({ name, arguments: args });
    return r.content.map((c) => c.text ?? "").join("\n");
  };
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const add = (html) => page.evaluate(`TERM.add(${JSON.stringify(html)})`);
  const cap = (n, text) => page.evaluate(`TERM.cap(${n}, ${JSON.stringify(esc(text))})`);
  const short = (text, lines = 9) => {
    const all = text.split("\n");
    return esc(all.slice(0, lines).join("\n")) + (all.length > lines ? `\n<span class="dim">… ${all.length - lines} more lines</span>` : "");
  };
  const rec = recorder(page, "agent-flow");
  const ERR = "Error: Cannot find module @rollup/rollup-win32-x64-msvc. npm has a bug related to optional dependencies (https://github.com/npm/cli/issues/4828). Please try `npm i` again after removing both package-lock.json and node_modules directory.";

  await cap(1, "The agent's build fails, so it asks dejafix first");
  await add(`<span class="ps">$</span> <span class="cmd">npm run build</span>\n<span class="bad">${esc(ERR)}</span>\n\n`);
  await rec.hold(3);
  await add(`<span class="tool">● dejafix.lookup</span>(error: "Error: Cannot find module @rollup/rollup-win32…")\n`);
  await rec.hold(1);
  const miss = await call("lookup", { error: ERR });
  await add(`<span class="res">${short(miss, 4)}</span>\n`);
  await rec.hold(3);

  await cap(2, "Nothing known, so it works the fix out and proposes it");
  await add(`<span class="dim">Not in the runbook. Reinstalling without the stale lock file…</span>\n`);
  await add(`<span class="ps">$</span> <span class="cmd">rm -rf node_modules package-lock.json &amp;&amp; npm install</span>\nadded 312 packages in 14s\n`);
  await add(`<span class="ps">$</span> <span class="cmd">npm run build</span>\n<span class="ok">✓ built in 2.41s</span>\n\n`);
  await rec.hold(3);
  await add(`<span class="tool">● dejafix.propose_fix</span>(title: "Rollup: missing native module after npm install", …)\n`);
  await rec.hold(0.8);
  const saved = await call("propose_fix", {
    title: "Rollup: missing native module after npm install",
    symptoms: ["Error: Cannot find module @rollup/rollup-win32-x64-msvc", "npm has a bug related to optional dependencies"],
    cause: "npm skipped Rollup's optional native package for this platform (npm bug 4828), usually because package-lock.json was made on another OS.",
    fix: "Delete `node_modules` and `package-lock.json`, then run `npm install` again.",
    tags: ["tool:rollup", "tool:npm"],
    found_by: "agent:claude-code",
  });
  await add(`<span class="res">${short(saved, 4)}</span>\n`);

  await cap(3, "It shows up in the review queue right away, for a person to check");
  await rec.burst(2500);
  await rec.hold(2);
  await frame.click(rec, ".review-actions button", "Approve");
  await rec.burst(1300);
  await rec.hold(1.5);

  await cap(4, "Next time, any agent on the team gets the fix at once");
  await add(`\n<span class="dim">— a week later, another session —</span>\n<span class="ps">$</span> <span class="cmd">npm run build</span>\n<span class="bad">Error: Cannot find module @rollup/rollup-win32-x64-msvc. …</span>\n`);
  await add(`<span class="tool">● dejafix.lookup</span>(error: "Error: Cannot find module @rollup/rollup-win32…")\n`);
  await rec.hold(1.2);
  const hit = await call("lookup", { error: ERR });
  await add(`<span class="res">${short(hit, 7)}</span>\n`);
  await rec.hold(3.5);
  const id = /\(([a-z0-9-]+), project/.exec(hit)?.[1] ?? /id: ([a-z0-9-]+)/.exec(hit)?.[1] ?? "rollup-missing-native-module-after-npm-install";
  await add(`<span class="tool">● dejafix.record_use</span>(id: "${esc(id)}", worked: true)\n`);
  const used = await call("record_use", { id, worked: true });
  await add(`<span class="res">${short(used, 2)}</span>\n`);
  await rec.hold(4);
  await client.close();
  rec.encode(out, { width: 1260, mp4: true });
  await page.size(W, H);
}
