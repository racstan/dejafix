# MCP tools

`npx dejafix` (no arguments) runs the MCP server on stdio. It has three tools, each described in one
line so they cost your agent as little context as possible.

The three together, with real calls: `lookup` finds nothing, the agent works the fix out and calls
`propose_fix`, the fix shows up live in the dashboard's review queue, a person approves it, and the next
`lookup` returns it (then `record_use`). Also as [MP4](media/agent-flow.mp4).

![An agent calls lookup, proposes a fix, it appears live in the review queue, is approved, and the next lookup returns it](media/agent-flow.gif)

## lookup

| Input | |
| --- | --- |
| `error` | The error message or raw error output. Stack traces and long logs are fine. |
| `include_proposed` | Also return fixes not yet reviewed by a person. Default false. |
| `limit` | 1 to 10; default 5. |

Returns the best matches, each with its title, id, scope, score, the cause in one line, the exact fix,
and a reminder to call `record_use` if it works. With no match it says so and suggests `propose_fix`.

How matching works: the error is normalized first (ANSI codes, paths, URLs, IPs, ports, timestamps,
durations, UUIDs, long hex ids and `pid N` become placeholders; line:column numbers are dropped), the
lines that look like errors are picked out of long output, then each fix's symptoms and title are scored
by containment, weighted word overlap (error codes like `EADDRINUSE` or `401` count most) and character
similarity. A symptom written as `/regex/flags` is matched as a regular expression. Only scores of 0.35
and up are returned; ties go to approved, then most-used, then most recently used fixes.

## propose_fix

| Input | |
| --- | --- |
| `title` | A few words naming the problem. |
| `symptoms` | Error strings as they appear (at least one). |
| `cause` | Why it happens. |
| `fix` | Exact steps or commands. |
| `notes`, `tags` | Optional. Tags by convention: `os:windows`, `tool:npm`, `service:postgres`. |
| `scope` | `project` (default) or `global`. |
| `found_by` | Default `agent:<the client's name>`. |
| `force` | Save even if a similar fix exists. |

Saves the fix as *proposed* for a person to review. Before saving, secrets are redacted (the reply lists
what was redacted); if something still looks like a secret, nothing is saved and the reply says why. If a
similar fix exists, nothing is saved and the reply lists it, so the agent can call `record_use` instead,
or call again with `force: true` if its fix really is different.

## record_use

| Input | |
| --- | --- |
| `id` | The fix's id, from `lookup`. |
| `worked` | Default true. False records that it was tried and didn't help. |
| `scope` | Needed only when the same id exists in both runbooks. |
| `note` | Optional (redacted before it is logged). |

A fix that worked gets its use count raised and its last-used date set; every call is logged for the
dashboard's use history.

## The Claude Code hook

`dejafix init --hook` adds `dejafix hook post-bash` for Claude Code's `PostToolUse` and
`PostToolUseFailure` events on the Bash tool. When a command fails and an approved fix matches its
output, the hook adds the fix (up to three) to the agent's context. Otherwise it prints nothing, and it
never fails the command.
