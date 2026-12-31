// What the hub on "What changed" shows while a recap is being made: which repos, and where each has got to. Pure.

import { RECAP_CHUNK, type Recap } from "./recap";

export type HubRepo = { repo: string; state: "waiting" | "active" | "done"; words: string; risky: boolean };
export type HubView = { repos: HubRepo[]; done: number; total: number; what: "read" | "reviewed" };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** `queue`: every repo in the order they are read. `size`: how many fit; with more, it moves on a page at a time. */
export function hubView(recap: Recap, queue: string[], size: number): HubView {
  const found = new Map(recap.repos.map((r) => [r.repo, r]));
  const risks = (repo: string) => found.get(repo)?.flags.filter((f) => f.level === "danger").length ?? 0;
  const result = (repo: string) => {
    const changes = found.get(repo)?.changesInAll ?? 0;
    const words = changes ? plural(changes, "change") : found.has(repo) ? "Read" : "Nothing new";
    return risks(repo) ? `${risks(repo)} risky, ${words.toLowerCase()}` : words;
  };

  if (recap.state === "collecting") {
    // On the last page there may be nothing left to start on.
    const from = Math.floor(Math.min(recap.read, queue.length - 1) / size) * size;
    const repos = queue.slice(from, from + size).map((repo, i): HubRepo => {
      const at = from + i;
      if (at < recap.read) return { repo, state: "done", words: result(repo), risky: risks(repo) > 0 };
      const active = at < recap.read + RECAP_CHUNK;
      return { repo, state: active ? "active" : "waiting", words: active ? "Reading" : "Waiting", risky: false };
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
      return { repo: r.repo, state: active ? "active" : "done", words, risky: !active && risks(r.repo) > 0 };
    }),
    done: reviewed.length - running.length,
    total: reviewed.length,
    what: "reviewed",
  };
}

/** A trace on the board: along its row, down at 45 degrees, and into its pin. Parallel, so none cross. */
export function trace(row: number, pin: number, end: number): string {
  const bend = end - 6;
  return `M0 ${row}H${bend - Math.abs(row - pin)}L${bend} ${pin}H${end}`;
}
