import { useEffect } from "react";

import { recordScore, useScores } from "@/client/api";
import { createStore } from "@/client/store";
import { AppLink, HEALTH } from "@/client/url";
import { moved, rating, readingAt, signed, type Reading, type Score } from "@/lib/score";
import { cn } from "@/lib/utils";

import { FxNumber } from "./refresh-fx";

export const DAY = 86_400_000;
/** The most the line shows, small and large. */
export const SHOWN_DAYS = 30;
/** The change beside the small score. */
const RECENT_DAYS = 7;
/** A change has to last this long to be kept: updates arrive one item at a time. */
const SETTLE_MS = 5_000;

export const inkOf = (by: number) => (by > 0 ? "text-emerald" : by < 0 ? "text-crimson" : "text-muted-foreground");

/** On Health, whether you've scrolled past the large score: the small one stands in for it then. */
export const pastLarge = createStore(false);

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

/** The score in the header of every page: how everything is doing, and which way it's going. Opens Health, and grows into it. */
export function ScoreLink({ line, now, onHealth }: { line: Reading[]; now: number; onHealth: boolean }) {
  const past = pastLarge.useValue();
  const value = line.at(-1)?.value;
  const by = moveSince(line, now - RECENT_DAYS * DAY);
  const span = spanWords(Math.min(RECENT_DAYS * DAY, now - (line[0]?.at ?? now)));
  const label =
    value === undefined
      ? "Health: checking"
      : `Health ${value} of 100, ${rating(value).word}${by ? `, ${signed(by)} in ${span}` : ""}. ${onHealth ? "Back to the top" : "Open Health"}`;
  return (
    <AppLink
      href={HEALTH}
      aria-label={label}
      title={label}
      onClick={() => onHealth && document.getElementById("stream")?.scrollTo({ top: 0 })}
      className={cn("flex h-10 shrink-0 items-center gap-2.5 rounded-md px-2 hover:bg-muted", onHealth && !past && "invisible")}
    >
      <Points value={value} className="text-[22px] leading-6 tracking-[-0.01em]" name={!onHealth || past} />
      <Trail line={line} now={now} className="hidden h-6.5 w-27 lg:block" name={!onHealth || past} />
      {by !== 0 && <span className={cn("font-mono text-xs max-sm:hidden", inkOf(by))}>{signed(by)}</span>}
    </AppLink>
  );
}

/**
 * The tenth is set small: it's there to show a small fix landing.
 * `name`: the one that moves to the next page. Only one on screen may have it.
 */
export function Points({ value, className, name }: { value?: number; className?: string; name: boolean }) {
  const [whole, tenth = "0"] = String(value).split(".");
  return (
    <span className={cn("inline-block font-semibold", className)} style={{ viewTransitionName: name ? "score" : undefined }}>
      {value === undefined ? (
        "–"
      ) : (
        <>
          <FxNumber value={whole} live />
          {value < 100 && (
            <span className="text-[0.55em] font-medium tracking-normal text-muted-foreground tabular-nums">
              .<FxNumber value={tenth} live />
            </span>
          )}
        </>
      )}
    </span>
  );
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

/** The score as a stepped line: it holds until something changes. Scaled to its own range, so small moves show. */
function Trail({ line, now, className, name }: { line: Reading[]; now: number; className?: string; name: boolean }) {
  const { shown, x } = windowOf(line, now);
  if (!shown.length) return null;
  const values = shown.map((r) => r.value);
  const mid = (Math.min(...values) + Math.max(...values)) / 2;
  const range = Math.max(10, Math.max(...values) - Math.min(...values));
  const y = (v: number) => 50 - ((v - mid) / range) * 84;
  const steps = shown.slice(1).map((r) => `H${x(r.at).toFixed(2)}V${y(r.value).toFixed(2)}`);
  return (
    <span aria-hidden className={className} style={{ viewTransitionName: name ? "score-line" : undefined }}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible">
        <path
          d={`M0 ${y(shown[0].value).toFixed(2)}${steps.join("")}H100`}
          fill="none"
          className="stroke-muted-foreground"
          strokeWidth={2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </span>
  );
}
