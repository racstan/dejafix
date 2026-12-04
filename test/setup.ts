// Runs before every test file. Tests never touch the real global runbook (~/.dejafix): each run
// gets a throwaway DEJAFIX_HOME.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll } from "vitest";

const home = mkdtempSync(join(tmpdir(), "dejafix-home-"));
process.env.DEJAFIX_HOME = home;
afterAll(() => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
