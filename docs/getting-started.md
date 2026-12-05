# Getting started

dejafix needs Node.js 20 or newer. Nothing else: no account, no service, no network.

## 1. Set up the runbook

In the root of your project:

```bash
npx dejafix init
```

It lists what it will change and asks once:

- creates `.dejafix/`, the runbook, with a `log/` folder that git ignores and a short README;
- with `--hook`, adds a Claude Code hook to `.claude/settings.json` (merged with what is there, never
  overwritten) that looks up failed shell commands by itself;
- prints the MCP config for Claude Code, Cursor and VS Code, the right one for your computer.

![npx dejafix init asks once, creates .dejafix and prints the MCP config](media/cli-init.gif)

Commit `.dejafix/` so your team shares it. `--yes` skips the question; `--global` sets up `~/.dejafix`
(or `$DEJAFIX_HOME`), a runbook that every project on your computer shares.

## 2. Connect your AI tool

Paste the snippet `init` printed. For Claude Code that is one command:

```bash
claude mcp add dejafix -- npx -y dejafix
```

On Windows: `claude mcp add dejafix -- cmd /c npx -y dejafix`. Your agent now has three tools:
`lookup`, `propose_fix` and `record_use`. See [tools.md](tools.md).

To have your agent use them without being asked, add a line to its instructions (`CLAUDE.md`,
`AGENTS.md`, `.cursorrules`):

> When a command fails with an error you don't immediately understand, call dejafix `lookup` with the
> error output first. When you fix a problem lookup didn't know, call `propose_fix`. When a looked-up fix
> works, call `record_use`.

## 3. Review what agents find

```bash
npx dejafix dashboard
```

The dashboard opens at http://localhost:4660. Fixes agents propose wait in the **Review queue**:
approve, edit or reject each one. Only approved fixes are returned by `lookup`. See
[dashboard.md](dashboard.md).

![Review queue: approving a fix, then merging a near-duplicate into the existing entry](media/review.gif)

Prefer the terminal? `npx dejafix review` walks through the same queue.

## 4. Add what you already know

Every team has a few fixes everyone keeps rediscovering. Add them in the dashboard (**Add a fix**) or
from the terminal:

```bash
npx dejafix add --title "Docker daemon not running" \
  --symptom "Cannot connect to the Docker daemon" \
  --cause "Docker Desktop is not started." \
  --fix "Start Docker Desktop, wait until it says Running, then retry." \
  --tag tool:docker --approve
```
