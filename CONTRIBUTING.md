# Contributing

Thanks for helping. Report problems and ideas through the [issue forms](https://github.com/racstan/dejafix/issues/new/choose); for code, open a pull request with tests for anything with logic. Please be kind: everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development

You need Node 20 or newer.

```bash
npm install
```

```bash
npm run typecheck && npm test && npm run build
```

`npm run build` compiles the CLI and MCP server to `dist/` and bundles the dashboard (React, in `src/ui/`) into `dist/ui/`. `node dist/cli.js --help` lists the commands; `node dist/cli.js` with no command starts the MCP server on stdio.

How each part works is in [docs/architecture.md](docs/architecture.md). `src/types.ts` is the one shared contract: change it there, never redefine its types elsewhere.

To try the dashboard on sample data without touching your own runbooks, make a throwaway sample and serve it (read the top of `scripts/make-sample.mjs` for its arguments):

```bash
npm run build && node scripts/make-sample.mjs <a temp folder>
```

Then, from that folder, with `DEJAFIX_HOME` pointing at its `global-home`, run `node <this repo>/dist/cli.js dashboard`.

The screenshots, GIFs and videos in `docs/media/` come from `scripts/screenshots.mjs` (`npm run build` first). It builds its own sample world (three projects and a global runbook, in a folder whose path shows nothing personal, such as `C:	emp\dejafix-media`), starts a dashboard on it, and drives headless Edge or Chrome; the CLI and the agent's MCP calls really run. It needs ffmpeg for the GIFs and videos. `--only stills,dashboard,cli,agent` (or one GIF's name) redoes a part. Look at every image before you commit it.

## Rules the code keeps

- Runtime dependencies stay `@modelcontextprotocol/sdk` and `zod`. Anything else is bundled or written by hand.
- No network calls and no telemetry. The dashboard binds 127.0.0.1 only.
- Everything saved, from MCP, the CLI or the dashboard, goes through secret redaction (`src/redact.ts`) and the duplicate check.
- It must work on Windows, macOS and Linux: use `node:path`, never hand-built `/` paths.

## Pull requests

- Keep each pull request to one change, and say what changed and how you tested it.
- Add or update tests for logic; for a dashboard change, add before and after screenshots.
- Add a line to `CHANGELOG.md` under "Unreleased".

## Releasing (maintainer)

1. Bump `version` in `package.json` (`npm install --package-lock-only` updates the lock file) and in `server.json` (its `version`, the npm package's `version` and the Docker image's tag), and add its section to `CHANGELOG.md`.
2. Commit, push, and wait for CI.
3. Publish a GitHub release whose tag is `v` plus that version (`v0.1.2`). The `Publish` workflow (`.github/workflows/publish.yml`) checks the tag matches, runs the checks and publishes to npm through trusted publishing, so no npm token is needed. It then publishes the Docker image and the entry in the official MCP Registry (`io.github.racstan/dejafix`).
