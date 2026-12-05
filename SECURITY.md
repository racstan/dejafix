# Security

## Reporting a security problem

Please report security problems privately, so they can be fixed before anyone else learns about them:

1. Open the [**Security** tab](https://github.com/racstan/dejafix/security) of this repository.
2. Choose **Report a vulnerability** and describe what you found, with the steps to reproduce it if you can.

Only the maintainer sees the report. You'll get a reply there, usually within a few days, and credit in the changelog when the fix is released if you'd like it.

Please don't report security problems in public issues. Everything else (bugs, setup trouble, ideas) is welcome in [GitHub issues](https://github.com/racstan/dejafix/issues).

## Supported versions

Fixes go into the latest release. Update with `npm install -g dejafix@latest`, or use `npx -y dejafix`, which always runs the latest.

## What dejafix does with your data

dejafix runs on your own computer and makes no network calls: no telemetry, no update checks.

- **Where it keeps things.** Each fix is a Markdown file in your project's `.dejafix/` folder, or in `~/.dejafix` for your global runbook (`DEJAFIX_HOME` moves it). Lookup and use logs are kept in `log/` inside that folder, which `dejafix init` keeps out of git.
- **Secrets are removed before saving.** Everything saved, whether by an agent over MCP, the CLI or the dashboard, is scanned first. Known secrets (API keys, tokens, private keys, `password=` style settings, emails and the like) are replaced with `[REDACTED:kind]`. A long random-looking string that it can't identify is refused rather than saved, so you can check it yourself.
- **The dashboard is local only.** It listens on `127.0.0.1` and rejects requests with another `Host` header, so it can't be reached from other computers or through DNS rebinding. Every change needs a token that only the dashboard's own page has, and must come from a localhost page, so another website you have open can't change your runbook.
- **The Claude Code hook** (`dejafix hook post-bash`) reads a failed command's output from Claude Code, looks it up in your runbooks on this computer, and hands any match back to Claude Code. It sends nothing anywhere else.

A runbook you commit to git is shared with everyone who can read that repository. Read new fixes in the review queue before approving them.
