// What the command bar and the repo list find. Pure.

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

/** A repo as you read it: just the name when it's yours, the whole slug when it's someone else's. */
export function repoLabel(repo: string, viewer: string): string {
  const [owner, name] = repo.split("/");
  return name && owner.toLowerCase() === viewer.toLowerCase() ? name : repo;
}

/** Repos matching what you typed, best first. Your own login isn't searched, as it's in every one of yours. */
export function searchRepos(repos: string[], query: string, viewer: string): string[] {
  const entries = repos.map((repo) => ({ id: repo, title: repoLabel(repo, viewer), detail: "" }));
  return search(entries, query, Infinity).map((e) => e.id);
}
