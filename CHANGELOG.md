# Changelog

All notable changes to dejafix.

## Unreleased

## 0.1.0 · First release

- **A runbook of known problems and their fixes**, one Markdown file per fix, in your project's `.dejafix/` folder or your global `~/.dejafix`.
- **Looked up by symptom.** Paste error output and dejafix finds the fixes for it, even when paths, ports, times and ids differ.
- **MCP server for AI coding agents** with three tools: `lookup` a fix before debugging, `propose_fix` after solving something new, and `record_use` when a fix helped.
- **Web dashboard** on localhost, in Progressor's look, light and dark: a review queue for fixes agents propose, search, add and edit, and stale fixes. It updates live as files change, and one dashboard (port 4660) shows every project that uses dejafix, with an **All projects** page; `dejafix dashboard` in another project reuses it.
- **CLI:** `init`, `dashboard`, `lookup`, `add`, `review`, `list` and `stats`.
- **Claude Code hook.** `dejafix init` can add a hook that looks up failed Bash commands by itself.
- **Safe by default.** Secrets are removed before saving (unknown random-looking tokens are refused), near-duplicates are merged instead of saved twice, and there's no network access and no telemetry.
