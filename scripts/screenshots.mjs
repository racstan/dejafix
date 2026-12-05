// Takes the README's screenshots and the frames of its demo GIF from a running sample dashboard
// (scripts/make-sample.mjs, then `dejafix dashboard`). Drives a headless Edge or Chrome through the
// DevTools protocol, so it needs no extra packages. A development tool only; not shipped.
//
//   node scripts/screenshots.mjs http://localhost:4895 docs/media [path-to-browser]
//
// Writes home.png, review.png, search.png, entry.png, projects.png, dark.png and demo.gif (needs ffmpeg on PATH).
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [base = "http://localhost:4895", outArg = "docs/media", browserArg] = process.argv.slice(2);
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const W = 1400;
const H = 900;

const candidates = [
  browserArg,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const browser = candidates.find((p) => existsSync(p));
if (!browser) throw new Error("No Edge or Chrome found; pass its path as the third argument.");

const profile = mkdtempSync(join(tmpdir(), "dejafix-shots-"));
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(browser, [`--headless=new`, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let wsUrl;
for (let i = 0; i < 50 && !wsUrl; i++) {
  await sleep(200);
  try {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    wsUrl = pages.find((p) => p.type === "page")?.webSocketDebuggerUrl;
  } catch {
    // not up yet
  }
}
if (!wsUrl) throw new Error("The browser did not start.");

const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let nextId = 1;
const waiting = new Map();
ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  if (msg.id && waiting.has(msg.id)) {
    waiting.get(msg.id)(msg);
    waiting.delete(msg.id);
  }
});
const send = (method, params = {}) =>
  new Promise((done, fail) => {
    const id = nextId++;
    waiting.set(id, (m) => (m.error ? fail(new Error(`${method}: ${m.error.message}`)) : done(m.result)));
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;

await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

/** Waits until the page has drawn its data (no loading line left) and the live dot is connected. */
async function ready(timeoutMs = 15000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const ok = await evaluate(`!!document.querySelector(".page") && !/Reading the runbook|Loading|Searching/.test(document.querySelector(".main")?.innerText ?? "") && !!document.querySelector(".live:not(.off):not(.connecting)")`).catch(() => false);
    if (ok) return;
    await sleep(150);
  }
  console.warn("  (page still loading after waiting; taking it anyway)");
}
async function go(path, settle = 500) {
  await send("Page.navigate", { url: base + path });
  await sleep(300);
  await ready();
  await sleep(settle);
}
async function shot(file) {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(out, file), Buffer.from(data, "base64"));
  console.log(`  ${file}`);
}
async function theme(t) {
  await evaluate(`localStorage.setItem("dejafix.theme", ${JSON.stringify(t)})`);
}
/** Types into the element matching the selector, the way React sees it. */
async function typeInto(selector, text) {
  await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, ${JSON.stringify(text)});
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.focus();
  })()`);
}
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)})?.click()`);
const clickText = (tag, text) =>
  evaluate(`[...document.querySelectorAll(${JSON.stringify(tag)})].find((b) => b.textContent.trim().startsWith(${JSON.stringify(text)}))?.click()`);

const ERROR = `> my-app@1.0.0 dev
> vite

error when starting dev server:
Error: listen EADDRINUSE: address already in use 127.0.0.1:5173
    at Server.setupListenHandle [as _listen2] (node:net:1872:16)
    at listenInCluster (node:net:1920:12)`;

try {
  console.log("Screenshots:");
  await go("/");
  await theme("light");
  await go("/");
  await shot("home.png");
  await go("/review");
  await shot("review.png");
  await go(`/search?text=${encodeURIComponent(ERROR)}`, 1400);
  await shot("search.png");
  await go("/entry/project/port-already-in-use-eaddrinuse");
  await shot("entry.png");
  await go("/projects");
  await shot("projects.png");
  await theme("dark");
  await go("/review");
  await shot("dark.png");
  await theme("light");

  // The demo: frames, each held for a number of seconds, joined into a GIF by ffmpeg.
  console.log("Demo frames:");
  const frames = [];
  const frame = async (seconds) => {
    const file = `frame-${String(frames.length).padStart(2, "0")}.png`;
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(profile, file), Buffer.from(data, "base64"));
    frames.push({ file, seconds });
  };
  await go("/");
  await frame(3);
  await go("/search");
  await frame(1.2);
  await typeInto("textarea", ERROR);
  await frame(2);
  await clickText("button", "Search");
  await sleep(300);
  await ready();
  await sleep(400);
  await frame(4.5);
  await go("/review");
  await frame(3.5);
  await clickText("button", "Approve");
  await sleep(250);
  await frame(0.6);
  await sleep(900);
  await frame(3);
  await go("/");
  await frame(3.5);
  await go("/add");
  await typeInto(".form input", "Leaked token in a fix");
  await typeInto(".form textarea", "401 Unauthorized");
  await evaluate(`(() => {
    const t = [...document.querySelectorAll(".form textarea")];
    const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, v); el.dispatchEvent(new Event("input", { bubbles: true })); };
    set(t[1], "The token expired.");
    set(t[2], "Use the new key Qx7mZp3LkV9aR2tYw8NbC4dF6gHj1sUe0iOq and restart.");
  })()`);
  await click(".form button[type=submit]");
  await sleep(1200);
  await frame(4);

  const list = frames.map((f) => `file '${join(profile, f.file).replace(/\\/g, "/")}'\nduration ${f.seconds}`).join("\n");
  const concat = join(profile, "frames.txt");
  writeFileSync(concat, `${list}\nfile '${join(profile, frames.at(-1).file).replace(/\\/g, "/")}'\n`);
  const gif = join(out, "demo.gif");
  const r = spawnSync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat, "-vf", "fps=10,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", gif],
    { stdio: "inherit" },
  );
  if (r.status !== 0) throw new Error("ffmpeg failed (is it on PATH?)");
  console.log(`  demo.gif (${frames.reduce((s, f) => s + f.seconds, 0).toFixed(1)} s)`);
} finally {
  ws.close();
  proc.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
