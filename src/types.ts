// The shapes every part of dejafix shares: the core library, the MCP server, the CLI and the
// dashboard. Keep this file the single contract; parts never redefine these.

/** proposed: an agent (or person) found it, waiting for review. approved: lookup returns it. retired: kept for history, never returned. */
export type EntryStatus = "proposed" | "approved" | "retired";

/** project: <repo>/.dejafix/. global: ~/.dejafix/ (or $DEJAFIX_HOME), shared by every project on this computer. */
export type Scope = "project" | "global";

/**
 * One known problem and its fix: one Markdown file, `<root>/<id>.md`.
 *
 * Frontmatter (YAML subset: scalars, quoted strings, lists of strings, one level of string map):
 *   id, title, symptoms, tags, status, created, last_used, use_count, found_by,
 *   and optionally versions (tool -> version when the fix was found) and merged_into.
 * Body: `## Cause`, `## Fix`, `## Notes` sections, in that order.
 */
export interface Entry {
  /** Slug made from the title, unique within its root: lowercase letters, digits and dashes. */
  id: string;
  title: string;
  /** Error strings as they appear, or /regex/flags patterns. Matched after normalization. */
  symptoms: string[];
  /** Free tags; by convention `os:windows`, `tool:npm`, `service:postgres`, or plain words. */
  tags: string[];
  status: EntryStatus;
  /** ISO date-time. */
  created: string;
  /** ISO date-time of the last record_use, or null if never used again. */
  last_used: string | null;
  use_count: number;
  /** Who found it: `agent:claude-code`, `agent:cursor`, `person:Priya`, or free text. */
  found_by: string;
  /** Tool versions when the fix was found, such as { node: "22.1.0" }; stale check compares them. */
  versions?: Record<string, string>;
  /** Set on a retired entry that was merged into another: that entry's id. */
  merged_into?: string;
  /** Markdown. */
  cause: string;
  /** Markdown: exact steps or commands. */
  fix: string;
  /** Markdown, may be empty. */
  notes: string;
}

/** An entry with where it lives. */
export interface StoredEntry extends Entry {
  scope: Scope;
  /** Absolute path of its file. */
  file: string;
}

/** Fields a caller gives to create an entry; the rest are filled in. */
export interface NewEntry {
  title: string;
  symptoms: string[];
  cause: string;
  fix: string;
  notes?: string;
  tags?: string[];
  versions?: Record<string, string>;
  found_by?: string;
  status?: EntryStatus;
}

/** One ranked lookup result. */
export interface Match {
  entry: StoredEntry;
  /** 0..1, higher is better. */
  score: number;
  /** The symptom or title text that matched best, for showing why. */
  matched: string;
}

/** What secret scanning found. */
export interface RedactResult {
  /** The text with each secret replaced by [REDACTED:<kind>]. */
  text: string;
  /** Kinds redacted, such as "github-token", "email", "connection-string". */
  redactions: string[];
  /** Set when something looks secret but cannot be safely classified: do not save, tell the user why. */
  refused?: string;
}

/** One line in <root>/log/lookups.jsonl. */
export interface LookupEvent {
  at: string;
  /** The normalized query, cut to 300 characters, already redacted. */
  query: string;
  /** Ids returned, best first. */
  results: string[];
  /** "mcp", "cli", "dashboard" or "hook". */
  via: string;
}

/** One line in <root>/log/uses.jsonl. */
export interface UseEvent {
  at: string;
  id: string;
  /** false when the agent tried it and it did not work. */
  worked: boolean;
  by?: string;
  note?: string;
}

/** One project folder in the per-user registry (`<globalRoot>/projects.json`). */
export interface ProjectEntry {
  /** Stable id used in dashboard URLs: slug of the folder name, "-", short hash of the full path. */
  id: string;
  /** The folder name. */
  name: string;
  /** The project folder full path (the folder that holds `.dejafix/`). */
  root: string;
}
