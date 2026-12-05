# dejafix

**A team-owned runbook of known problems and fixes, looked up by symptom.** For AI coding agents and the people who work with them.

Your AI agent looks up an error before it starts debugging, and proposes a fix after it solves something new. You approve fixes on a dashboard. Fixes are Markdown files in your project's `.dejafix/` folder, so they live in git with your code.

It's free for personal and other noncommercial use under the [PolyForm Noncommercial License 1.0.0](https://github.com/racstan/dejafix/blob/main/LICENSE.md).

- Source and full docs: https://github.com/racstan/dejafix
- npm: `npx dejafix`

## Use it

Your AI app starts the container itself for each conversation, so you save the command once. Your project folder is mounted into the container, because that's where `.dejafix/` is kept.

**Claude Code**, in your project's folder (macOS or Linux):

```bash
claude mcp add dejafix -- docker run -i --rm -v "$PWD:$PWD" -w "$PWD" -v dejafix-data:/data rachitasthana/dejafix
```

**Other apps** (Claude Desktop, Cursor, VS Code…), in the app's MCP settings:

```json
{
  "mcpServers": {
    "dejafix": {
      "command": "docker",
      "args": ["run", "-i", "--rm", "-v", "/path/to/project:/path/to/project", "-w", "/path/to/project",
        "-v", "dejafix-data:/data", "rachitasthana/dejafix"]
    }
  }
}
```

**The dashboard**, at http://localhost:4660:

```bash
docker run -d --name dejafix --restart unless-stopped -v "$PWD:$PWD" -w "$PWD" -v dejafix-data:/data -p 127.0.0.1:4660:4660 rachitasthana/dejafix dashboard --no-open
```

Publish the port on `127.0.0.1` only, with the same number on both sides of `-p`. On Windows, mount the folder under `/work`: `-v "C:\Projects\shop:/work/shop" -w /work/shop`.

## Tags

`latest` and each version (`0.1.2`, …), for `linux/amd64` and `linux/arm64`. The same image is on `ghcr.io/racstan/dejafix`.
