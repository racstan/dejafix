// The MCP server: three tools with short descriptions (agents pay for every word in their context).
// All behaviour lives in Service, so the CLI and the dashboard act identically.
import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";
import { Service } from "./service.js";
import type { Match } from "./types.js";

export const VERSION: string = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function formatLookup(matches: Match[]): string {
  if (matches.length === 0) {
    return "No known fix found. If you work it out, call propose_fix once so the team keeps it.";
  }
  return matches
    .map(({ entry: e, score }) =>
      [
        `${e.title} (id: ${e.id}, scope: ${e.scope}, score: ${score.toFixed(2)}${e.status === "proposed" ? ", not yet reviewed" : ""})`,
        `Cause: ${oneLine(e.cause)}`,
        `Fix:\n${e.fix.trim()}`,
        `If it works, call record_use with id "${e.id}"${e.scope === "global" ? ' and scope "global"' : ""}.`,
      ].join("\n"),
    )
    .join("\n\n---\n\n");
}

export function createServer(service: Service = new Service()): McpServer {
  const server = new McpServer({ name: "dejafix", version: VERSION });
  const client = () => server.server.getClientVersion()?.name;

  server.registerTool(
    "lookup",
    {
      description: "Look up a known fix for an error. Pass the raw error output.",
      inputSchema: {
        error: z.string().describe("Error text; raw output is fine."),
        include_proposed: z.boolean().optional().describe("Also return fixes not yet reviewed by a person."),
        limit: z.number().int().min(1).max(10).optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ error, include_proposed, limit }) => {
      const opts: { via: string; includeProposed?: boolean; limit?: number } = { via: "mcp" };
      if (include_proposed) opts.includeProposed = true;
      if (limit) opts.limit = limit;
      return { content: [{ type: "text", text: formatLookup(service.lookup(error, opts)) }] };
    },
  );

  server.registerTool(
    "propose_fix",
    {
      description: "Save a fix you found for a person to review. Call after you solve a problem lookup did not know.",
      inputSchema: {
        title: z.string().min(1),
        symptoms: z.array(z.string()).min(1).describe("Error strings as they appear."),
        cause: z.string(),
        fix: z.string().describe("Exact steps or commands."),
        notes: z.string().optional(),
        tags: z.array(z.string()).optional(),
        scope: z.enum(["project", "global"]).optional().describe("Default project."),
        found_by: z.string().optional(),
        force: z.boolean().optional().describe("Save even if a similar entry exists."),
      },
    },
    async (a) => {
      const input = {
        title: a.title,
        symptoms: a.symptoms,
        cause: a.cause,
        fix: a.fix,
        found_by: a.found_by ?? (client() ? `agent:${client()}` : "agent"),
        scope: a.scope ?? "project",
        ...(a.notes !== undefined && { notes: a.notes }),
        ...(a.tags && { tags: a.tags }),
        ...(a.force && { force: true }),
      };
      let r;
      try {
        r = service.propose(input);
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
      const red = r.redactions.length ? ` Redacted before saving: ${r.redactions.join(", ")}.` : "";
      let text: string;
      if (r.refused) text = `Not saved. ${r.refused}`;
      else if (r.duplicates) {
        const list = r.duplicates.map((m) => `- ${m.entry.title} (id: ${m.entry.id}, scope: ${m.entry.scope}, score: ${m.score.toFixed(2)})`).join("\n");
        text = `Not saved: similar entries already exist.\n${list}\nIf one of them fixed it, call record_use. If yours is really different, call propose_fix again with force: true.${red}`;
      } else {
        text = `Saved as proposed: ${r.saved!.id} (${r.saved!.scope}). A person will review it in the dashboard.${red}`;
      }
      return { content: [{ type: "text", text }] };
    },
  );

  server.registerTool(
    "record_use",
    {
      description: "Tell dejafix whether a looked-up fix worked, so good fixes rank higher.",
      inputSchema: {
        id: z.string(),
        worked: z.boolean().optional().describe("Default true."),
        scope: z.enum(["project", "global"]).optional(),
        note: z.string().optional(),
      },
    },
    async ({ id, worked, scope, note }) => {
      try {
        const opts: { worked: boolean; by: string; scope?: "project" | "global"; note?: string } = { worked: worked ?? true, by: client() ? `agent:${client()}` : "agent" };
        if (scope) opts.scope = scope;
        if (note) opts.note = note;
        const e = service.recordUse(id, opts);
        return { content: [{ type: "text", text: `Recorded for ${e.id}: ${opts.worked ? "worked" : "did not work"} (used ${e.use_count} times).` }] };
      } catch (e) {
        return { isError: true, content: [{ type: "text", text: e instanceof Error ? e.message : String(e) }] };
      }
    },
  );

  return server;
}
