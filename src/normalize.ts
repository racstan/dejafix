// Turns raw error output into a comparable form, so the same problem on two machines (different
// paths, ports, timestamps, ids) looks the same. Decision: a path becomes <path> whole, file name
// included, because file names in errors are usually project-specific noise; the error text and
// codes (ENOENT, EADDRINUSE, 401) are what identify a problem.

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;
const PRE = String.raw`(^|[\s"'(=\[])`;

export function normalizeError(raw: string): string {
  let s = raw.replace(/\r\n?/g, "\n").replace(ANSI, "");
  // URLs first, so their paths and ports are not handled twice.
  s = s.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi, "<url>");
  // Timestamps, dates, times.
  s = s.replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g, "<time>");
  s = s.replace(/\b\d{4}[-/]\d{2}[-/]\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, "<time>");
  s = s.replace(/\b\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?\b/g, "<time>");
  // UUIDs.
  s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>");
  // Paths: Windows drive, UNC, POSIX / home / relative.
  s = s.replace(/\b[A-Za-z]:[\\/][^\s"'<>|:*?]*/g, "<path>");
  s = s.replace(/\\\\[\w.$-]+\\[^\s"'<>|:]*/g, "<path>");
  s = s.replace(new RegExp(`${PRE}((?:~|\\.{1,2})?\\/[^\\s"'<>)\\]:,;]*[\\w.-])`, "g"), "$1<path>");
  s = s.replace(new RegExp(`${PRE}(\\.{1,2}\\\\[^\\s"'<>)\\]:,;]*[\\w.-])`, "g"), "$1<path>");
  s = s.replace(new RegExp(`${PRE}([\\w.@-]+(?:[\\\\/][\\w.@-]+)+\\.\\w{1,5})(?![\\w/])`, "g"), "$1<path>");
  // IPs and ports.
  s = s.replace(/:::\d{2,5}\b/g, " <ip>:<port>");
  s = s.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "<ip>");
  s = s.replace(
    /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){1,7}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?|(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|::[0-9a-f]{1,4})(?![\w:])/gi,
    "<ip>",
  );
  s = s.replace(/\bports?\s+\d{2,5}\b/gi, "port <port>");
  s = s.replace(/(<ip>|\blocalhost|\b[\w-]+(?:\.[\w-]+)+):\d{2,5}\b/gi, "$1:<port>");
  s = s.replace(/(?<![\w:<]):\d{2,5}\b(?!:\d)/g, ":<port>");
  // Durations.
  s = s.replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|sec|secs|seconds|minutes|min|µs|us|ns)\b/gi, "<time>");
  // Ids.
  s = s.replace(/\bpid[\s=:]*\d+/gi, "pid <id>");
  s = s.replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,}\b/gi, "<id>");
  // line:col such as :12:5
  s = s.replace(/:\d+:\d+\b/g, "").replace(/\(\d+,\d+\)/g, "");
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

const ERRORISH =
  /error|failed|failure|fatal|exception|denied|refused|not found|cannot|can't|unable|invalid|unauthori[sz]ed|forbidden|timed? ?out|\bE[A-Z]{3,}\b|\b[45]\d\d\b|\bERR!|panic|abort/i;

/** True when at least one line of the output looks like an error (unlike errorLines, no fallback). */
export function hasErrorLines(raw: string): boolean {
  return raw.replace(ANSI, "").split(/\r?\n/).some((l) => ERRORISH.test(l));
}

/** The lines of multi-line output that look like errors: deduped (after normalizing), at most 10. */
export function errorLines(raw: string): string[] {
  const lines = raw
    .replace(ANSI, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const pick = (ls: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const l of ls) {
      if (/^at\s+\S+.*\(.*\)$/.test(l) || /^at\s+\S+:\d+/.test(l)) continue; // stack frames
      const n = normalizeError(l);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push(l);
      if (out.length >= 10) break;
    }
    return out;
  };
  const hits = pick(lines.filter((l) => ERRORISH.test(l)));
  return hits.length ? hits : pick(lines);
}
