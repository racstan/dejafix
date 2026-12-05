# dejafix

A team-owned runbook of known problems and fixes, looked up by symptom. Sibling of Progressor
(C:\Programming\CompStack\Progressor): copy its patterns, never depend on it.

- Stack: TypeScript, Node 20+, runtime deps only `@modelcontextprotocol/sdk` and `zod`. React 19 UI in
  `src/ui`, bundled by `scripts/build-ui.mjs`. Dashboard on Node's `http`, no framework. Tests: vitest.
- `src/types.ts` is the one shared contract. Don't redefine its types elsewhere.
- No network calls, no telemetry. The dashboard binds 127.0.0.1 only.
- Everything saved (MCP, CLI, dashboard) goes through redaction (`src/redact.ts`) and duplicate checks.
- Must work on Windows, macOS and Linux: use `node:path`, never hand-built `/` paths.
- Checks: `npm run typecheck && npm test && npm run build`.
- How each area works: `docs/architecture.md`.
- Public repo on GitHub (racstan/dejafix) and an npm package. No Gitea for this project: CI is GitHub
  Actions only (`.github/workflows/test.yml`).
