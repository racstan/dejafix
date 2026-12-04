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

