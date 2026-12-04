// Finds existing entries a new one probably repeats, using the same matcher as lookup so "already
// known" means what it means when searching. Each of the candidate's symptoms and its title is run
// as a query; retired entries are ignored (rank skips them).
import { rank } from "./match.js";
import type { Match, NewEntry, StoredEntry } from "./types.js";

export function findDuplicates(candidate: NewEntry, existing: StoredEntry[], threshold = 0.6): Match[] {
  const best = new Map<string, Match>();
  for (const q of [...candidate.symptoms, candidate.title]) {
    if (!q.trim()) continue;
    for (const m of rank(q, existing, { limit: 10, minScore: threshold })) {
      const key = `${m.entry.scope}:${m.entry.id}`;
      if (!best.has(key) || best.get(key)!.score < m.score) best.set(key, m);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}
