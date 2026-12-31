// What the hub on "What changed" shows while a recap is being made: which repos, and where each has got to. Pure.

import { RECAP_CHUNK, type Period, type Recap } from "./recap";

/** `short`: the words where there is little room. */
export type HubRepo = { repo: string; state: "waiting" | "active" | "done"; words: string; short: string; risky: boolean };
export type HubView = { repos: HubRepo[]; done: number; total: number; what: "read" | "reviewed" };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The Hub reads this many unless TRIAGE_MAX_REPOS says otherwise. */
const USUAL_MAX = 50;

/**
 * What to show from the click until the Hub has a recap of its own: nothing read yet. The Hub reads the repos the
 * last security scan did (`scanned`), most recently pushed first (`repos`: all of yours in that order).
 */
export function firstRecap(days: Period, repos: string[], scanned: string[] = repos): { recap: Recap; queue: string[] } {
  const queue = [...new Set([...repos.filter((r) => scanned.includes(r)), ...scanned])].slice(0, USUAL_MAX);
  return { recap: { days, since: "", until: "", state: "collecting", read: 0, total: queue.length, repos: [] }, queue };
}

/** `queue`: every repo in the order they are read. `size`: how many fit; with more, it moves on a page at a time. */
export function hubView(recap: Recap, queue: string[], size: number): HubView {
  const found = new Map(recap.repos.map((r) => [r.repo, r]));
  const risks = (repo: string) => found.get(repo)?.flags.filter((f) => f.level === "danger").length ?? 0;
  const result = (repo: string) => {
    const changes = found.get(repo)?.changesInAll ?? 0;
    const words = changes ? plural(changes, "change") : found.has(repo) ? "Read" : "Nothing new";
    return risks(repo) ? `${risks(repo)} risky, ${words.toLowerCase()}` : words;
  };

  const brief = (repo: string) => (risks(repo) ? `${risks(repo)} risky` : result(repo));

  if (recap.state === "collecting") {
    // On the last page there may be nothing left to start on.
    const from = Math.floor(Math.min(recap.read, queue.length - 1) / size) * size;
    const repos = queue.slice(from, from + size).map((repo, i): HubRepo => {
      const at = from + i;
      if (at < recap.read) return { repo, state: "done", words: result(repo), short: brief(repo), risky: risks(repo) > 0 };
      const active = at < recap.read + RECAP_CHUNK;
      const words = active ? "Reading" : "Waiting";
      return { repo, state: active ? "active" : "waiting", words, short: words, risky: false };
    });
    return { repos, done: recap.read, total: recap.total, what: "read" };
  }

  const reviewed = recap.repos.filter((r) => r.review);
  const running = reviewed.filter((r) => r.review?.state === "running");
  // Those Claude is at come first when they don't all fit; otherwise nothing moves as they finish.
  const shown = reviewed.length > size ? [...running, ...reviewed.filter((r) => r.review?.state !== "running")].slice(0, size) : reviewed;
  return {
    repos: shown.map((r) => {
      const active = r.review?.state === "running";
      const words = active ? "Claude is reading" : r.review?.state === "none" ? "Not reviewed" : result(r.repo);
      const short = active ? "Reading" : r.review?.state === "none" ? words : brief(r.repo);
      return { repo: r.repo, state: active ? "active" : "done", words, short, risky: !active && risks(r.repo) > 0 };
    }),
    done: reviewed.length - running.length,
    total: reviewed.length,
    what: "reviewed",
  };
}

/** A trace on the board: along its row, at 45 degrees, and level into its pin, its corners rounded by `r`. Parallel, so none cross. */
export function trace(row: number, pin: number, bend: number, end: number, r: number): string {
  if (row === pin) return `M4 ${row}H${end}`;
  const turn = bend - Math.abs(pin - row);
  const c = r * 0.7;
  const y = Math.sign(pin - row) * c;
  return `M4 ${row}H${turn - r}Q${turn} ${row} ${turn + c} ${row + y}L${bend - c} ${pin - y}Q${bend} ${pin} ${bend + r} ${pin}H${end}`;
}

/** How wide each card is, of 6: three to a row, with the last row filled too. */
export function cardSpans(n: number): number[] {
  if (n === 1) return [6];
  const wide = n % 3 === 0 ? 0 : n % 3 === 2 ? 2 : 4;
  return Array.from({ length: n }, (_, i) => (i < n - wide ? 2 : 3));
}
