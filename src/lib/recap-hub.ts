// The board on "What changed" while a recap is being made: every repo a light on a wire into the chip. Pure.

import { RECAP_AT_ONCE, type Making, type Period, type Recap } from "./recap";

/** `words`: for whoever points at it. */
export type HubRepo = { repo: string; state: "waiting" | "active" | "done"; words: string; changes: number; risky: boolean };
export type HubView = { repos: HubRepo[]; done: number; total: number; what: "read" | "reviewed" };

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The Hub reads this many unless TRIAGE_MAX_REPOS says otherwise. */
const USUAL_MAX = 50;

/**
 * What to show from the click until the Hub has a recap of its own: nothing read yet. The Hub reads the repos the
 * last security scan did (`scanned`), most recently pushed first (`repos`: all of yours in that order).
 */
export function firstRecap(days: Period, repos: string[], scanned: string[] = repos): { recap: Recap; making: Making } {
  const queue = [...new Set([...repos.filter((r) => scanned.includes(r)), ...scanned])].slice(0, USUAL_MAX);
  return {
    recap: { days, since: "", until: "", state: "collecting", read: 0, total: queue.length, repos: [] },
    making: { days, queue, reading: queue.slice(0, RECAP_AT_ONCE), done: [] },
  };
}

/** How it ends: nothing is being read any more, and unless it stopped early, everything was. `last`: how far it was before. */
export const finished = (recap: Recap, last: Making): Making => ({ ...last, reading: [], done: recap.stopped ? last.done : last.queue });

/** Every repo, always in the order of the queue, so none changes place. */
export function hubView(recap: Recap, { queue, reading, done }: Pick<Making, "queue" | "reading" | "done">): HubView {
  const found = new Map(recap.repos.map((r) => [r.repo, r]));
  const collecting = recap.state === "collecting";
  const active = new Set(collecting ? reading : recap.repos.filter((r) => r.review?.state === "running").map((r) => r.repo));
  const read = new Set(done);
  const repos = queue.map((repo): HubRepo => {
    if (active.has(repo)) return { repo, state: "active", words: collecting ? "Reading" : "Claude is reading", changes: 0, risky: false };
    // It stopped early: the rest is never read.
    if (!read.has(repo)) return { repo, state: "waiting", words: collecting ? "Waiting" : "Not read", changes: 0, risky: false };
    const r = found.get(repo);
    const changes = r?.changesInAll ?? 0;
    const risks = r?.flags.filter((f) => f.level === "danger").length ?? 0;
    const words = changes ? plural(changes, "change") : r ? "Read" : "Nothing new";
    return { repo, state: "done", words: risks ? `${risks} risky, ${words.toLowerCase()}` : words, changes, risky: risks > 0 };
  });
  const reviewed = recap.repos.filter((r) => r.review).length;
  if (collecting || !reviewed) return { repos, done: recap.read, total: recap.total, what: "read" };
  return { repos, done: reviewed - active.size, total: reviewed, what: "reviewed" };
}

export type Place = { side: "left" | "right"; row: number; col: number };

/**
 * Where each of `n` repos sits, on up to `most` wires a side: `col` counts outwards from the chip. More repos make longer
 * rows, not more of them. Those read one after the other are far apart, so the board doesn't fill from one end.
 */
export function places(n: number, most: number): { rows: number; cols: number; at: Place[] } {
  const rows = Math.min(most, Math.ceil(n / 2));
  const wires = rows * 2;
  const step = strideOf(n);
  const at = Array.from({ length: n }, (_, i): Place => {
    const slot = (i * step) % n;
    const wire = slot % wires;
    return { side: wire % 2 ? "right" : "left", row: wire >> 1, col: Math.floor(slot / wires) };
  });
  return { rows, cols: n ? Math.ceil(n / wires) : 0, at };
}

/** Near the golden section of `n`, and sharing no factor with it, so that every place is used once. */
function strideOf(n: number): number {
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  let step = Math.max(1, Math.round(n * 0.618));
  while (gcd(step, n) !== 1) step++;
  return step;
}

/** A trace on the board: from `x` along its row, at 45 degrees, and level into its pin, its corners rounded by `r`. Parallel, so none cross. */
export function trace(row: number, pin: number, bend: number, end: number, r: number, x = 4): string {
  if (row === pin) return `M${x} ${row}H${end}`;
  const turn = bend - Math.abs(pin - row);
  const c = r * 0.7;
  const y = Math.sign(pin - row) * c;
  return `M${x} ${row}H${turn - r}Q${turn} ${row} ${turn + c} ${row + y}L${bend - c} ${pin - y}Q${bend} ${pin} ${bend + r} ${pin}H${end}`;
}

/** How wide each card is, of 6: three to a row, with the last row filled too. */
export function cardSpans(n: number): number[] {
  if (n === 1) return [6];
  const wide = n % 3 === 0 ? 0 : n % 3 === 2 ? 2 : 4;
  return Array.from({ length: n }, (_, i) => (i < n - wide ? 2 : 3));
}
