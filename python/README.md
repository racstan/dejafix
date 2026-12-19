# dejafix-mcp

Déjà fix: a team-owned runbook of known problems and fixes, looked up by symptom. For AI coding agents and the people who work with them.

This is the Python package of [dejafix](https://github.com/racstan/dejafix): the same program as on npm, run with a bundled Node.js, so you do not need Node installed. It is published as `dejafix-mcp` because the name `dejafix` on PyPI belongs to an unrelated project; the command it installs is still `dejafix`.

```sh
pipx install dejafix-mcp            # installs the `dejafix` command
uvx --from dejafix-mcp dejafix init # or run it once, with no install
dejafix dashboard
```

Add it to your MCP client as a stdio server:

```json
{ "mcpServers": { "dejafix": { "command": "uvx", "args": ["--from", "dejafix-mcp", "dejafix"] } } }
```

It runs on your computer and uploads nothing. See the [full README](https://github.com/racstan/dejafix#readme) for the commands, the dashboard and the MCP tools.

Licensed under PolyForm Noncommercial 1.0.0.
