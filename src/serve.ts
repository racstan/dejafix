// Runs the MCP server on stdio. Stdout belongs to the protocol: log only to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

export async function serve(): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}

await serve();
