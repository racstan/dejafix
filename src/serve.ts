// Runs the MCP server on stdio. Stdout belongs to the protocol: log only to stderr.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerIfProject } from "./registry.js";
import { createServer } from "./server.js";
import { projectRoot } from "./store.js";

export async function serve(): Promise<void> {
  registerIfProject(projectRoot(process.cwd())); // lets the one dashboard list this project; never fails
  await createServer().connect(new StdioServerTransport());
}

await serve();
