// What every command needs from the outside world, so tests can inject it: output, a way to ask
// questions, stdin, and the service. Commands return an exit code and never call process.exit.
import { createInterface } from "node:readline/promises";
import { Service } from "../service.js";

export interface IO {
  out(s: string): void;
  err(s: string): void;
  /** Asks one question; resolves to the answer (empty when stdin is closed). */
  ask(question: string): Promise<string>;
  /** All of stdin, or "" when stdin is a terminal. */
  readStdin(): Promise<string>;
  service(): Service;
  cwd: string;
  interactive: boolean;
}

export function defaultIO(): IO {
  let rl: ReturnType<typeof createInterface> | undefined;
  return {
    out: (s) => void process.stdout.write(`${s}\n`),
    err: (s) => void process.stderr.write(`${s}\n`),
    async ask(q) {
      rl ??= createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await rl.question(q);
      } catch {
        return "";
      }
    },
    async readStdin() {
      if (process.stdin.isTTY) return "";
      let s = "";
      for await (const c of process.stdin) s += c;
      return s;
    },
    service: () => new Service(),
    cwd: process.cwd(),
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  };
}


/**
 * A fix's Markdown made readable in a terminal: code fences (```sh) are dropped and the code inside
 * them is indented two more spaces instead; runs of blank lines become one. Every line gets `indent`.
 */
export function fixForTerminal(fix: string, indent = "    "): string {
  const out: string[] = [];
  let inCode = false;
  for (const line of fix.trim().split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (line.trim() === "" && (out.length === 0 || out[out.length - 1] === "")) continue;
    out.push(line.trim() === "" ? "" : `${indent}${inCode ? "  " : ""}${line}`);
  }
  while (out[out.length - 1] === "") out.pop();
  return out.join("\n");
}
