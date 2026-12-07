# Changelog

All notable changes to dejafix.

## 0.1.3 · Docker image and MCP Registry

- **In the official [MCP Registry](https://registry.modelcontextprotocol.io/)** as `io.github.racstan/dejafix`, published with every release.
- **Docker image**: `ghcr.io/racstan/dejafix` (and `rachitasthana/dejafix` on Docker Hub), for `linux/amd64` and `linux/arm64`, published with every release. See "Run it with Docker" in the README.

## 0.1.2 · README

- The README on npm matches the one on GitHub.

## 0.1.1 · License

- **dejafix is licensed under the [PolyForm Noncommercial License 1.0.0](https://github.com/racstan/dejafix/blob/main/LICENSE.md):** free for personal and other noncommercial use; use in or for a business needs a commercial license from the author.
- In the terminal, `dejafix lookup` and `dejafix review` show a fix's commands without Markdown code fences.

## 0.1.0 · First release

- **A runbook of known problems and their fixes**, one Markdown file per fix, in your project's `.dejafix/` folder or your global `~/.dejafix`.
- **Looked up by symptom.** Paste error output and dejafix finds the fixes for it, even when paths, ports, times and ids differ.
- **MCP server for AI coding agents** with three tools: `lookup` a fix before debugging, `propose_fix` after solving something new, and `record_use` when a fix helped.
- **Web dashboard** on localhost, in Progressor's look, light and dark: a review queue for fixes agents propose, search, add and edit, and stale fixes. It updates live as files change, and one dashboard (port 4660) shows every project that uses dejafix, with an **All projects** page; `dejafix dashboard` in another project reuses it.
- **CLI:** `init`, `dashboard`, `lookup`, `add`, `review`, `list` and `stats`.
- **Claude Code hook.** `dejafix init` can add a hook that looks up failed Bash commands by itself.
- **Safe by default.** Secrets are removed before saving (unknown random-looking tokens are refused), near-duplicates are merged instead of saved twice, and there's no network access and no telemetry.
