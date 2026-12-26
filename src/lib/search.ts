// What the command bar finds. Pure.

export type Entry = { id: string; title: string; detail: string; repo?: string };

/**
 * Entries holding every word you typed, in any order. Matches at the start of a word in the
 * title come first, then any in the title, then the rest; ties keep the order given.
 */
export function search<T extends Entry>(entries: T[], query: string, limit = 12): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries.slice(0, limit);
  return entries
    .flatMap((entry) => {
      const title = entry.title.toLowerCase();
      const all = `${title} ${entry.detail} ${entry.repo ?? ""}`.toLowerCase();
      if (!words.every((w) => all.includes(w))) return [];
      const score = words.reduce((n, w) => {
        const at = title.indexOf(w);
        return n + (at === -1 ? 0 : at === 0 || /[^a-z0-9]/.test(title[at - 1]) ? 2 : 1);
      }, 0);
      return [{ entry, score }];
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((m) => m.entry);
}
