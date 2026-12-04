// Secret scanning for everything dejafix saves or logs. Known kinds become [REDACTED:<kind>].
// After that, any long high-entropy mixed-case token we could not classify makes the result
// `refused`: when unsure, we save nothing and say why. Decisions: pure-hex strings (git SHAs,
// sha256: image digests, md5) are hashes, not secrets, so they are left alone; emails are redacted.
import type { NewEntry, RedactResult } from "./types.js";

const PLACEHOLDER = /^(\[REDACTED|<|\$|\*+$|x+$|null$|true$|false$|undefined$|none$|changeme$|your[_-]|example|\{\{)/i;
const PLAIN_WORD = /^[a-z]{1,12}$/;

type Rule = [kind: string, re: RegExp];

// Specific token shapes. Order matters: anthropic before openai.
const TOKEN_RULES: Rule[] = [
  ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\b/g],
  ["aws-access-key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ["github-token", /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g],
  ["gitlab-token", /\bglpat-[A-Za-z0-9_-]{16,}\b/g],
  ["slack-token", /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/g],
  ["stripe-key", /\b[sr]k_live_[A-Za-z0-9]{16,}\b/g],
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9_-]{16,}/g],
  ["openai-key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{30,}\b/g],
  ["npm-token", /\bnpm_[A-Za-z0-9]{30,}\b/g],
];

function hit(text: string, kind: string, re: RegExp, found: Set<string>, replacer?: (...m: string[]) => string | undefined): string {
  return text.replace(re, (...args) => {
    const m = args.slice(0, -2) as string[];
    const rep = replacer ? replacer(...m) : `[REDACTED:${kind}]`;
    if (rep === undefined) return m[0]!;
    found.add(kind);
    return rep;
  });
}

const ASSIGN = new RegExp(
  String.raw`(["']?[\w.-]*(?:password|passwd|pwd|secret|token|api[_-]?key|apikey)[\w.-]*["']?)(\s*[:=]\s*)("[^"\n]*"|'[^'\n]*'|[^\s,;&"'\]})]+)`,
  "gi",
);

function assignKind(key: string): string {
  const k = key.toLowerCase();
  if (/pass|pwd/.test(k)) return "password";
  if (/api[_-]?key|apikey/.test(k)) return "api-key";
  if (/token/.test(k)) return "token";
  return "secret";
}

export function shannon(s: string): number {
  const counts = new Map<string, number>();
  for (const c of s) counts.set(c, (counts.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) h -= (n / s.length) * Math.log2(n / s.length);
  return h;
}

export function redact(text: string): RedactResult {
  const found = new Set<string>();
  let t = text;
  for (const [kind, re] of TOKEN_RULES) t = hit(t, kind, re, found);
  // user:pass@host keeps scheme and host.
  t = hit(t, "connection-string", /\b([a-z][a-z0-9+.-]*:\/\/)([^\s:@\/"']+):([^\s@\/"']+)@/gi, found, (_m, scheme) => `${scheme}[REDACTED:connection-string]@`);
  t = hit(t, "bearer-token", /\b(Bearer\s+)([A-Za-z0-9._~+\/=-]{8,})/g, found, (_m, p, v) => (PLACEHOLDER.test(v!) ? undefined : `${p}[REDACTED:bearer-token]`));
  t = hit(t, "basic-auth", /\b(Basic\s+)([A-Za-z0-9+\/]{8,}={0,2})/g, found, (_m, p, v) => (PLACEHOLDER.test(v!) ? undefined : `${p}[REDACTED:basic-auth]`));
  t = t.replace(ASSIGN, (m: string, key: string, sep: string, value: string) => {
    const quoted = /^["']/.test(value);
    const inner = quoted ? value.slice(1, -1) : value;
    if (!inner || PLACEHOLDER.test(inner) || inner.includes("[REDACTED:")) return m;
    if (!quoted && sep.includes(":") && !sep.includes("=") && (PLAIN_WORD.test(inner) || inner.length < 6) && !/^["']/.test(key)) return m;
    const kind = assignKind(key);
    found.add(kind);
    const q = quoted ? value[0]! : "";
    return `${key}${sep}${q}[REDACTED:${kind}]${q}`;
  });
  t = hit(t, "email", /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, found);

  const result: RedactResult = { text: t, redactions: [...found] };
  for (const m of t.matchAll(/[A-Za-z0-9+=_-]{32,}/g)) {
    const tok = m[0];
    if (/^[0-9a-f]+$/i.test(tok)) continue; // hash-like
    if (!(/[a-z]/.test(tok) && /[A-Z]/.test(tok) && /\d/.test(tok))) continue;
    if (shannon(tok) <= 4.0) continue;
    result.refused = `Possible secret near "${tok.slice(0, 4)}...${tok.slice(-4)}" (${tok.length} characters, not a known kind). Nothing was saved: remove it or replace it with a placeholder, then try again.`;
    break;
  }
  return result;
}

export interface EntryRedaction {
  entry: NewEntry;
  redactions: string[];
  refused?: string;
}

/** Runs redact over every text field of a new entry and merges the results. */
export function redactEntry(e: NewEntry): EntryRedaction {
  const kinds = new Set<string>();
  let refused: string | undefined;
  const one = (s: string): string => {
    const r = redact(s);
    for (const k of r.redactions) kinds.add(k);
    refused ??= r.refused;
    return r.text;
  };
  const entry: NewEntry = {
    ...e,
    title: one(e.title),
    symptoms: e.symptoms.map(one),
    cause: one(e.cause),
    fix: one(e.fix),
  };
  if (e.notes !== undefined) entry.notes = one(e.notes);
  if (e.tags) entry.tags = e.tags.map(one);
  const out: EntryRedaction = { entry, redactions: [...kinds] };
  if (refused) out.refused = refused;
  return out;
}
