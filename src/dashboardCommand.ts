// `dejafix dashboard [--port n] [--no-open] [--global]`: placeholder. The dashboard helper replaces
// this file with the real command.
import type { IO } from "./commands/io.js";
import { defaultIO } from "./commands/io.js";

export async function runDashboardCommand(_args: string[], io: IO = defaultIO()): Promise<number> {
  io.err("dashboard not built yet");
  return 1;
}
