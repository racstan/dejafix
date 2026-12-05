// A terminal window drawn in the headless browser, for recording the CLI. Commands really run (the output
// is dejafix's own); only the typing is played back. Interactive questions are answered one at a time,
// after the question has been printed.
import { spawn } from "node:child_process";
import { sleep } from "./cdp.mjs";
import { cliPath } from "./world.mjs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const TERMINAL_CSS = `
  .term { background: #15171a; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column;
    box-shadow: 0 10px 30px rgba(0,0,0,.25), 0 0 0 1px rgba(255,255,255,.06) inset; }
  .term .bar { height: 34px; flex: none; display: flex; align-items: center; gap: 8px; padding: 0 14px; background: #24272b; color: #9aa1a9;
    font: 13px "Segoe UI", system-ui, sans-serif; }
  .term .dot { width: 12px; height: 12px; border-radius: 50%; background: #4a4f55; }
  .term .bar .t { flex: 1; text-align: center; margin-right: 52px; }
  .term .screen { flex: 1; overflow: hidden; padding: 14px 18px; }
  .term pre { margin: 0; font: 15px/1.5 "Cascadia Mono", Consolas, "DejaVu Sans Mono", monospace; color: #d7dae0; white-space: pre-wrap; word-break: break-word; }
  .term .ps { color: #7ec699; } .term .cmd { color: #ffffff; } .term .ans { color: #ffd479; }
  .term .dim { color: #8b939c; } .term .hit { color: #7fc1ff; }
  .term .cur { display: inline-block; width: .6em; height: 1.15em; vertical-align: -.2em; background: #d7dae0; }
`;

export function terminalPage({ title, width, height }) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; height: 100%; background: #f3f3f1; }
    body { padding: 22px; box-sizing: border-box; }
    ${TERMINAL_CSS}
    .term { width: ${width - 44}px; height: ${height - 44}px; }
  </style></head><body>
  <div class="term"><div class="bar"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="t">${esc(title)}</span></div>
  <div class="screen" id="screen"><pre id="out"></pre></div></div>
  <script>
    const out = document.getElementById("out"), screen = document.getElementById("screen");
    window.TERM = {
      add(html) { out.querySelector(".cur")?.remove(); out.insertAdjacentHTML("beforeend", html); screen.scrollTop = screen.scrollHeight; },
      cursor() { out.querySelector(".cur")?.remove(); out.insertAdjacentHTML("beforeend", '<span class="cur"></span>'); screen.scrollTop = screen.scrollHeight; },
      clear() { out.innerHTML = ""; },
    };
  </script></body></html>`;
}

/** Colours a little of dejafix's plain output so a GIF is easier to read (the text itself is unchanged). */
export function tint(text) {
  return esc(text)
    .split("\n")
    .map((l) =>
      /^\S.*\(.*score \d/.test(l) || /^(Approved|Saved|Done\.)/.test(l) || /^[a-z][a-z ()]+:$/.test(l)
        ? `<span class="hit">${l}</span>`
        : /^\s*(Cause|Fix|Matched|Symptoms?|Tags|Found by|Notes)\b[^:]*:/.test(l)
          ? l.replace(/^(\s*[A-Z][a-z ]+:)/, '<span class="dim">$1</span>')
          : l,
    )
    .join("\n");
}

/** Drives one terminal: a prompt, typed commands, real output. `rec` records frames. */
export function terminal(page, rec, { prompt, env, cwd }) {
  const t = {
    async show() {
      await page.evaluate(`TERM.add(${JSON.stringify(`<span class="ps">${esc(prompt)}</span> `)}); TERM.cursor()`);
    },
    async type(text, cls = "cmd", { cps = 28 } = {}) {
      const step = text.length > 60 ? 3 : 2;
      for (let i = 0; i < text.length; i += step) {
        await page.evaluate(`TERM.add(${JSON.stringify(`<span class="${cls}">${esc(text.slice(i, i + step))}</span>`)}); TERM.cursor()`);
        await rec.hold(step / cps);
      }
    },
    async print(html, hold = 0) {
      await page.evaluate(`TERM.add(${JSON.stringify(html)})`);
      if (hold) await rec.hold(hold);
    },
    /**
     * Shows `shown` being typed, runs dejafix with `args` (stdin from `input`), answers each question in
     * `answers` ([pattern, reply]) when it appears, and prints the output as it comes.
     */
    async run(shown, args, { input, answers = [], pause = 0.6, after = 2.5 } = {}) {
      await t.show();
      await rec.hold(0.5);
      await t.type(shown);
      await rec.hold(pause);
      await page.evaluate(`TERM.add("\\n")`);
      const child = spawn(process.execPath, [cliPath, ...args], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
      let pending = ""; // output not yet drawn
      let since = ""; // output since the last answer, where the next question is looked for
      let finished = false;
      const exited = new Promise((r) => child.on("close", (code) => { finished = true; r(code); }));
      const take = (d) => {
        pending += d;
        since += d;
      };
      child.stdout.on("data", take);
      child.stderr.on("data", take);
      if (input !== undefined) child.stdin.end(input);
      else if (answers.length === 0) child.stdin.end();
      const flush = async () => {
        if (!pending) return false;
        const text = pending;
        pending = "";
        await page.evaluate(`TERM.add(${JSON.stringify(tint(text))})`);
        return true;
      };
      for (const [pattern, reply] of answers) {
        const until = Date.now() + 10000;
        while (!pattern.test(since) && !finished && Date.now() < until) await sleep(30);
        if (!pattern.test(since)) throw new Error(`The question ${pattern} never came. Output so far:\n${since}`);
        since = "";
        await flush();
        await page.evaluate(`TERM.cursor()`);
        await rec.hold(1.4);
        await t.type(reply, "ans", { cps: 40 });
        await rec.hold(0.35);
        await page.evaluate(`TERM.add("\\n")`);
        child.stdin.write(`${reply}\n`);
        await sleep(150);
        if (await flush()) await rec.hold(0.4);
      }
      if (input === undefined) child.stdin.end();
      const code = await exited;
      await flush();
      await rec.hold(after);
      return code;
    },
  };
  return t;
}
