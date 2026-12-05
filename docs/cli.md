# The CLI

```
dejafix                      run the MCP server on stdio (what your AI tool starts)
dejafix init [folder]        set up .dejafix/ and print MCP config   [--global] [--hook] [--yes]
dejafix dashboard            open the web dashboard                  [--port n] [--no-open] [--global]
dejafix lookup "<error>"     find known fixes (or pipe output in)    [--all] [--json]
dejafix add                  add a fix (asks questions with no flags)
dejafix review               approve or reject proposed fixes        [--list]
dejafix list                 list fixes                              [--status s] [--global] [--json]
dejafix stats                counts, top problems, lookups           [--json]
dejafix hook post-bash       the Claude Code hook (reads the hook's JSON on stdin)
dejafix --version, --help
```

Every command has `--help`.

## init

`dejafix init [folder] [--global] [--hook] [--yes]` creates `.dejafix/` in the folder (the current one by
default) and prints the MCP config. `--hook` adds the Claude Code hook. `--global` sets up
`~/.dejafix` (or `$DEJAFIX_HOME`) instead. It lists the changes and asks once; `--yes` skips that.

![dejafix init asks once, creates .dejafix and prints the MCP config](media/cli-init.gif)

## lookup

```bash
dejafix lookup "Error: listen EADDRINUSE: address already in use :::3000"
npm run dev 2>&1 | dejafix lookup
```

Prints the known fixes, best first. `--all` also searches fixes not yet approved; `--json` prints
machine-readable output. Exit code: **0** something matched, **2** nothing did, **1** usage error.

![npm run dev output piped into dejafix lookup prints the team's fix](media/cli-lookup.gif)

## add

`dejafix add [--title T] [--symptom S]... [--cause C] [--fix F] [--notes N] [--tag T]... [--global] [--approve] [--force]`

With no flags it asks for each part. `--symptom` and `--tag` can be repeated. New fixes start as
*proposed* unless you pass `--approve`. If a similar fix exists it shows it and saves nothing; `--force`
saves anyway. Secrets are redacted first, and anything that still looks secret is refused.

![dejafix add asks for the title, symptoms, cause, fix, notes and tags, then saves the fix as proposed](media/cli-add.gif)

## review

`dejafix review` shows each proposed fix and asks: **a**pprove, **r**eject (retire), **s**kip,
**q**uit. `--list` only lists them.

![dejafix review approves one fix, skips the next and quits](media/cli-review.gif)

## list, stats

`dejafix list [--status proposed|approved|retired] [--global] [--json]` lists fixes from the project and
global runbooks (`--global`: only the global one). `dejafix stats [--json]` shows counts, the most-used
fixes, this week's lookups, the top problems and the lookups nothing matched.

![dejafix stats: counts, most-used fixes, top problems and lookups with no answer](media/cli-stats.gif)

## dashboard

`dejafix dashboard [--port n] [--no-open] [--global]` serves the dashboard on
`http://localhost:4660` (or `$DEJAFIX_PORT`; the next free port if it is taken). `--port 0` picks any
free port. Ctrl+C stops it. If a dejafix dashboard already answers on that port (`/api/info` says
`app: "dejafix"`), the command reuses it: it adds this project to the list, prints and opens
`http://localhost:4660/?project=<id>` and exits 0 instead of starting a second server. `dejafix init`,
`dejafix dashboard` and the MCP server register the project they run in. See [dashboard.md](dashboard.md).

## Environment

| Variable | What it does |
| --- | --- |
| `DEJAFIX_HOME` | Where the global runbook lives (default `~/.dejafix`). |
| `DEJAFIX_PORT` | The dashboard's port (default 4660). |
| `DEJAFIX_REGISTRY` | The list of projects the dashboard serves (default `<DEJAFIX_HOME>/projects.json`). |
