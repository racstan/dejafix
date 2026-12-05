// What every dashboard route uses to answer and to read what it was sent. Pattern from Progressor:
// a per-process token that only the served page knows, an x-dejafix header per kind of change, and
// a localhost Origin on the same port.
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";

/** Made when the process starts, injected into index.html, and sent back as x-dejafix-token. */
export const dashboardToken = randomBytes(24).toString("hex");

export const BODY_LIMIT = 64 * 1024;

export function hasDashboardToken(req: IncomingMessage): boolean {
  const sent = Buffer.from(String(req.headers["x-dejafix-token"] ?? ""));
  const want = Buffer.from(dashboardToken);
  return sent.length === want.length && timingSafeEqual(sent, want);
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

/** Whether a POST comes from the dashboard's own page: kind header, token, and a localhost Origin on this port. */
export function isFromDashboardPage(req: IncomingMessage, kind: string): boolean {
  if (req.headers["x-dejafix"] !== kind || !hasDashboardToken(req)) return false;
  try {
    const origin = new URL(String(req.headers.origin ?? ""));
    const port = (req.headers.host ?? "").match(/:(\d+)$/)?.[1] ?? "80";
    return ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) && (origin.port || "80") === port;
  } catch {
    return false;
  }
}

/** Reads a request body, or undefined when it is bigger than the limit (the rest is read and dropped). */
export function readBody(req: IncomingMessage, limit: number): Promise<string | undefined> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let over = Number(req.headers["content-length"]) > limit;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
      } else if (!over) chunks.push(c);
    });
    req.on("end", () => done(over ? undefined : Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => done(undefined));
  });
}

/** Answers 413 (the body was read and dropped already). */
export function answerTooBig(res: ServerResponse): void {
  if (res.headersSent || res.destroyed) return;
  json(res, 413, { error: "That is too long (64 KB at most)." });
}

/** Reads a JSON object body, answering 415, 413 or 400 itself and giving undefined when anything is wrong. */
export async function readJsonBody(req: IncomingMessage, res: ServerResponse): Promise<Record<string, unknown> | undefined> {
  if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return void json(res, 415, { error: "Send it as JSON." });
  const text = await readBody(req, BODY_LIMIT);
  if (text === undefined) return void answerTooBig(res);
  try {
    const body = JSON.parse(text) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    /* answered below */
  }
  return void json(res, 400, { error: "That is not valid JSON." });
}
