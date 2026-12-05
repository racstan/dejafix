// Shared helpers for the media scripts: a headless Edge or Chrome driven through the DevTools protocol
// (no extra packages), a frame recorder, and ffmpeg encoding to GIF, MP4 and WebM. Development only.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CANDIDATES = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
];

/** Starts the browser and connects to its first page. */
export async function openBrowser({ width = 1400, height = 900, browserPath } = {}) {
  const browser = [browserPath, process.env.DEJAFIX_BROWSER, ...CANDIDATES].filter(Boolean).find((p) => existsSync(p));
  if (!browser) throw new Error("No Edge or Chrome found; set DEJAFIX_BROWSER to its path.");
  const profile = mkdtempSync(join(tmpdir(), "dejafix-media-"));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "--hide-scrollbars", "--no-first-run", "--force-color-profile=srgb",
    // keep a headless window drawing at full speed, so every capture gets a fresh frame
    "--disable-gpu", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: "ignore" });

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
  const send = (method, params = {}, timeoutMs = 20000) =>
    new Promise((done, fail) => {
      if (process.env.MEDIA_DEBUG) console.log(`    > ${method} ${method === "Runtime.evaluate" ? params.expression.slice(0, 90).replace(/\s+/g, " ") : ""}`);
      const id = nextId++;
      const timer = setTimeout(() => {
        waiting.delete(id);
        fail(new Error(`${method}: no answer from the browser in ${timeoutMs / 1000} s`));
      }, timeoutMs);
      waiting.set(id, (m) => {
        clearTimeout(timer);
        if (m.error) fail(new Error(`${method}: ${m.error.message}`));
        else done(m.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression, contextId) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
    if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result?.value;
  };
  await send("Page.enable");
  const page = {
    send,
    evaluate,
    profile,
    width,
    height,
    async size(w, h, mobile = false, scale = 1) {
      page.width = w;
      page.height = h;
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: scale, mobile });
      await send("Emulation.setTouchEmulationEnabled", { enabled: mobile });
    },
    async screenshot() {
      // headless Edge now and then never answers a capture; asking again gets one
      for (let attempt = 1; ; attempt++) {
        try {
          const { data } = await send("Page.captureScreenshot", { format: "png" }, 5000);
          return Buffer.from(data, "base64");
        } catch (e) {
          if (attempt >= 4) throw e;
          console.warn(`  (screenshot attempt ${attempt} timed out; trying again)`);
        }
      }
    },
    async navigate(url) {
      await send("Page.navigate", { url });
    },
    /** Shows an HTML document made here (a terminal, a split view). */
    async html(doc, from = "about:blank") {
      // start from a fresh page, so nothing the last page defined (its globals) is left behind; an iframe
      // is only drivable (in this process) when the page is on the iframe's own site, hence `from`
      await send("Page.navigate", { url: from });
      await sleep(from === "about:blank" ? 200 : 1200);
      const { frameTree } = await send("Page.getFrameTree");
      await send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: doc });
    },
    /** An execution context inside the first child frame (an iframe), for driving it. */
    async childContext() {
      let child;
      for (let i = 0; i < 50 && !child; i++) {
        const { frameTree } = await send("Page.getFrameTree");
        child = frameTree.childFrames?.[0]?.frame;
        if (!child) await sleep(200);
      }
      if (!child) throw new Error("No iframe on the page.");
      const { executionContextId } = await send("Page.createIsolatedWorld", { frameId: child.id, worldName: "media" });
      return executionContextId;
    },
    async close() {
      ws.close();
      proc.kill();
      await sleep(500);
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
  await page.size(width, height);
  return page;
}

/** Collects screenshots, each shown for a number of seconds, and turns them into a GIF and a video. */
export function recorder(page, name) {
  const frames = [];
  const dir = mkdtempSync(join(page.profile, `${name}-`));
  const save = (png, seconds) => {
    const file = join(dir, `f${String(frames.length).padStart(4, "0")}.png`);
    writeFileSync(file, png);
    frames.push({ file, seconds });
  };
  return {
    frames,
    /** One frame, held for the given time. */
    async hold(seconds) {
      save(await page.screenshot(), seconds);
    },
    /** Frames as fast as the browser gives them for `ms`, each held for as long as it really lasted (motion). */
    async burst(ms) {
      const until = Date.now() + ms;
      let last = Date.now();
      let png = await page.screenshot();
      while (Date.now() < until) {
        const next = await page.screenshot();
        const now = Date.now();
        save(png, Math.min(0.2, (now - last) / 1000));
        last = now;
        png = next;
      }
      save(png, Math.min(0.2, Math.max(0.05, (Date.now() - last) / 1000)));
    },
    /** Adds time to the last frame. */
    extend(seconds) {
      frames.at(-1).seconds += seconds;
    },
    get seconds() {
      return frames.reduce((s, f) => s + f.seconds, 0);
    },
    /** Writes <name>.gif (and .mp4 / .webm when asked) to `out`. `width` scales the GIF. */
    encode(out, { width, colors = 128, mp4 = false, webm = false, gif = true } = {}) {
      const list = frames.map((f) => `file '${f.file.replace(/\\/g, "/")}'\nduration ${f.seconds.toFixed(3)}`).join("\n");
      const concat = join(dir, "frames.txt");
      writeFileSync(concat, `${list}\nfile '${frames.at(-1).file.replace(/\\/g, "/")}'\n`);
      const input = ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concat];
      const written = [];
      const run = (args, file) => {
        const r = spawnSync("ffmpeg", [...input, ...args, file], { stdio: "inherit" });
        if (r.status !== 0) throw new Error(`ffmpeg failed for ${file} (is it on PATH?)`);
        written.push(`${file.split(/[\\/]/).pop()} ${(statSync(file).size / 1e6).toFixed(2)} MB`);
      };
      const scale = width ? `scale=${width}:-2:flags=lanczos,` : "";
      if (gif) {
        run(["-vf", `fps=12,${scale}split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`], join(out, `${name}.gif`));
      }
      const even = "scale=trunc(iw/2)*2:trunc(ih/2)*2";
      if (mp4) run(["-vf", `fps=30,${even}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-preset", "slow", "-movflags", "+faststart"], join(out, `${name}.mp4`));
      if (webm) run(["-vf", `fps=30,${even}`, "-c:v", "libvpx-vp9", "-crf", "36", "-b:v", "0", "-row-mt", "1"], join(out, `${name}.webm`));
      console.log(`  ${written.join(", ")} (${this.seconds.toFixed(1)} s)`);
    },
  };
}

/** A fake mouse pointer drawn on the page, so a GIF shows where the clicks go. */
export const POINTER = `(() => {
  if (document.getElementById("media-pointer")) return;
  const p = document.createElement("div");
  p.id = "media-pointer";
  p.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24"><path d="M4 2l14 10-6.2 1.3L15.5 21l-3 1.3-3.6-7.6L4 19z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  Object.assign(p.style, { position: "fixed", left: "0", top: "0", zIndex: 2147483647, pointerEvents: "none", transition: "transform .55s cubic-bezier(.3,.7,.3,1)", transform: "translate(-60px,-60px)", filter: "drop-shadow(0 1px 2px rgba(0,0,0,.35))" });
  const ring = document.createElement("div");
  ring.id = "media-ring";
  Object.assign(ring.style, { position: "fixed", width: "28px", height: "28px", borderRadius: "50%", border: "2px solid #2f80ed", zIndex: 2147483646, pointerEvents: "none", opacity: "0", transition: "opacity .35s, transform .35s", left: "0", top: "0" });
  document.documentElement.append(ring, p);
})()`;
