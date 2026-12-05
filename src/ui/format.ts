// Small pure helpers for showing dates and lists.

const UNITS: [number, string][] = [
  [86_400_000 * 365, "year"],
  [86_400_000 * 30, "month"],
  [86_400_000 * 7, "week"],
  [86_400_000, "day"],
  [3_600_000, "hour"],
  [60_000, "minute"],
];

/** "3 days ago", "just now", "never" (for null). */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "never";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "unknown";
  const diff = now - t;
  if (diff < 60_000) return "just now";
  for (const [ms, name] of UNITS) {
    if (diff >= ms) {
      const n = Math.floor(diff / ms);
      return `${n} ${name}${n === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

export const fullDate = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
};

/** One item per non-empty line. */
export const lines = (s: string): string[] => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

/** Comma-separated tags. */
export const commaList = (s: string): string[] => s.split(",").map((x) => x.trim()).filter(Boolean);

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The tile letters for a project: the first letters of its first two words ("acme-shop" -> "AS"). */
export function projectInitials(name: string): string {
  const words = name.trim().split(/[\s\-_.]+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}
