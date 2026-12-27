import { useEffect } from "react";

import { recordScore, useScores } from "@/client/api";
import { moved, readingAt, type Reading, type Score } from "@/lib/score";

export const DAY = 86_400_000;
/** The most the line shows. */
export const SHOWN_DAYS = 30;
/** A change has to last this long to be kept: updates arrive one item at a time. */
const SETTLE_MS = 5_000;

export const inkOf = (by: number) => (by > 0 ? "text-emerald" : by < 0 ? "text-crimson" : "text-muted-foreground");

/**
 * What the score has been, up to now, and keeps it when it changes. Empty until there is one.
 * `score`: undefined until everything has been checked; the last kept one holds meanwhile.
 */
export function useScoreLine(score: Score | undefined, now: number): Reading[] {
  const { data } = useScores();
  const log = data?.ok ? data.data : undefined;
  const last = log?.at(-1)?.value;
  const loaded = log !== undefined;
  // As text: the score is a new object on every render, and only a different one restarts the wait.
  const fresh = score && JSON.stringify(score);

  useEffect(() => {
    if (fresh === undefined || !loaded) return;
    const next = JSON.parse(fresh) as Score;
    if (last === next.value && settled !== undefined) {
      settled = next.value;
      return;
    }
    // This tab's own score didn't move, another tab recorded a different one. Answering that would have two
    // tabs that count differently (one on an older build, say) overrule each other for ever.
    if (settled === next.value) return;
    // Nothing moved, so there's nothing to wait out, and a change right after loading can already say why.
    const wait = last === next.value ? 0 : SETTLE_MS;
    const id = setTimeout(() => {
      const before = settled;
      settled = next.value;
      void recordScore(next).catch(() => (settled = before));
    }, wait);
    return () => clearTimeout(id);
  }, [fresh, loaded, last]);

  if (!log) return score ? [{ at: now, value: score.value }] : [];
  // The number on screen ends the line, so the two never disagree while a change settles.
  return score && last !== score.value
    ? [...log, { at: Math.max(now, (log.at(-1)?.at ?? 0) + 1), value: score.value, settling: true }]
    : log;
}
/**
 * This tab's score as last recorded, by it or another tab. None yet: the first goes out even if nothing moved,
 * as a log from before causes were kept needs something to compare with.
 */
let settled: number | undefined;

/** How far the score moved since then, or since the first reading if that's later. */
export function moveSince(line: Reading[], at: number): number {
  const then = readingAt(line, at);
  return then ? moved(then.value, line.at(-1)!.value) : 0;
}

/** "7 days", "5 hours": how long ago, in full. */
export function spanWords(ms: number): string {
  const hours = Math.max(1, Math.round(ms / 3_600_000));
  const [n, unit] = hours < 24 ? [hours, "hour"] : [Math.round(hours / 24), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** What of the line falls in the window, starting at its left edge, or where tracking started. */
export function windowOf(line: Reading[], now: number) {
  // As much as there is, up to what's shown.
  const days = Math.min(SHOWN_DAYS, Math.max(1 / 24, (now - (line[0]?.at ?? now)) / DAY));
  const start = now - days * DAY;
  const from = readingAt(line, start);
  const shown = from ? [{ ...from, at: Math.max(from.at, start) }, ...line.filter((r) => r.at > Math.max(from.at, start))] : [];
  // `now` ticks once a minute, so the newest reading can be a little past it.
  const x = (at: number) => Math.min(100, Math.max(0, ((at - start) / (now - start)) * 100));
  return { start, shown, x };
}
