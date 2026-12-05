#!/usr/bin/env node
// `dejafix` with no arguments (or `serve`) runs the MCP server on stdio. Other subcommands are
// loaded only when used, so the server and the hook start fast.
//   init, dashboard, lookup, add, review, list, stats, hook post-bash, --version, --help
// Exit codes: 0 ok, 1 error or bad usage; `lookup` exits 2 when nothing matched.
const USAGE = `dejafix: a team runbook of known problems and fixes, looked up by error text.

Usage: dejafix [command]

  (none), serve        run the MCP server on stdio (what your AI tool starts)
  init [folder]        set up .dejafix/ and print MCP config   [--global] [--hook] [--yes]
  lookup "<error>"     find known fixes (or pipe output in)    [--all] [--json]; exit 2 = no match
  add                  add an entry (asks questions with no flags)
  review               approve or reject proposed entries      [--list]
  list                 list entries                            [--status s] [--global] [--json]
  stats                counts, top problems, lookups           [--json]
  dashboard            open the web dashboard                  [--port n] [--no-open] [--global]
  hook post-bash       Claude Code hook for failed Bash commands (reads JSON on stdin)
  --version, --help

Run "dejafix <command> --help" for details.`;

const [cmd, ...rest] = process.argv.slice(2);

async function main(): Promise<number | undefined> {
  switch (cmd) {
    case undefined:
    case "serve":
      await import("./serve.js");
      return undefined; // keeps running until stdin closes
    case "--version":
    case "-v": {
      const { VERSION } = await import("./server.js");
      console.log(VERSION);
      return 0;
    }
    case "--help":
    case "-h":
    case "help":
      console.log(USAGE);
      return 0;
    case "hook": {
      if (rest[0] !== "post-bash") return 0; // unknown hooks do nothing, never fail
      const { runHook } = await import("./hook.js");
      let input = "";
      for await (const chunk of process.stdin) input += chunk;
      const out = runHook(input);
      if (out) process.stdout.write(`${out}\n`);
      return 0;
    }
    case "init":
      return (await import("./initCommand.js")).runInitCommand(rest);
    case "dashboard":
      return (await import("./dashboardCommand.js")).runDashboardCommand(rest);
    case "lookup":
      return (await import("./commands/lookup.js")).runLookupCommand(rest);
    case "add":
      return (await import("./commands/add.js")).runAddCommand(rest);
    case "review":
      return (await import("./commands/review.js")).runReviewCommand(rest);
    case "list":
      return (await import("./commands/list.js")).runListCommand(rest);
    case "stats":
      return (await import("./commands/stats.js")).runStatsCommand(rest);
    default:
      console.error(`Unknown command "${cmd}".\n\n${USAGE}`);
      return 1;
  }
}

try {
  const code = await main();
  if (code !== undefined) process.exit(code);
} catch (e) {
  if (cmd === "hook") process.exit(0);
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
