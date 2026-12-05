# The entry format

Each fix is one Markdown file, `<runbook>/<id>.md`: YAML frontmatter, then the sections `## Cause`,
`## Fix` and `## Notes` (optional). See the example in the [README](../README.md#an-entry).

| Field | |
| --- | --- |
| `id` | Made from the title: lowercase letters, digits and dashes, unique in its runbook. Also the file name. |
| `title` | A few words naming the problem. |
| `status` | `proposed` (waiting for review), `approved` (returned by lookup) or `retired` (kept for history). |
| `symptoms` | Error text as it appears, or `/regex/flags`. |
| `tags` | Free words; by convention `os:…`, `tool:…`, `service:…`. |
| `found_by` | `agent:<name>`, `person:<name>` or free text. |
| `created`, `last_used` | ISO date-times; `last_used` is `null` until the fix is used again. |
| `use_count` | How many times `record_use` said it worked. |
| `versions` | Optional: tool versions when it was found (`node: 22.1.0`). The stale check compares them. |
| `merged_into` | Set on a retired fix that was merged into another. |

Only a small part of YAML is used: plain or double-quoted strings, lists of strings (`  - item`), `[]`,
`null`, whole numbers, and one level of `key: value` under `versions`. dejafix writes fields in a fixed
order and quotes only what needs it, so a fix edited in the dashboard shows a small, readable diff. You
can edit the files by hand; a file that doesn't parse is skipped and listed on the dashboard.

## The runbooks

- **Project**: `.dejafix/` in the nearest folder at or above the current one that has it (else beside the
  nearest `.git`). Commit it.
- **Global**: `~/.dejafix`, or `$DEJAFIX_HOME`. For fixes about your machine rather than one project.

`log/` in each runbook holds `lookups.jsonl` and `uses.jsonl`: what was looked up (normalized and
redacted) and which fixes were used. Git ignores it.

## Stale fixes

A fix is stale when it has not been used for 90 days (or, if it was never used, 90 days after it was
made), or when a tool in its `versions` is now on a different major version. Stale fixes are listed on
the dashboard so someone can check them and retire the ones that no longer apply.
