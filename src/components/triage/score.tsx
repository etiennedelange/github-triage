import { useEffect, useState, type PointerEvent } from "react";

import { recordScore, useScores } from "@/client/api";
import { AppLink, filterHref } from "@/client/url";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { changes, moved as movedBy, rating, readingAt, SCORE_DAYS, signed, type Cause, type Reading, type Score } from "@/lib/score";
import { ago, relativeAge } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { FxNumber } from "./refresh-fx";

const DAY = 86_400_000;
/** The trend beside the number. */
const RECENT_DAYS = 7;
/** A change has to last this long to be kept: updates arrive one item at a time. */
const SETTLE_MS = 5_000;

const iso = (at: number) => new Date(at).toISOString();
const inkOf = (by: number) => (by > 0 ? "text-emerald" : "text-crimson");

/**
 * How everything is doing, as one number, and which way it's going. Always about everything,
 * whatever the filters. Opens to what's holding it down.
 * `score`: undefined until everything has been checked; the last kept one shows meanwhile.
 * `compact`: just the number and its change, for the header where there's no rail.
 */
export function ScoreMeter({ score, partial, now, compact }: { score?: Score; partial: boolean; now: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const { data } = useScores();
  const log = data?.ok ? data.data : undefined;
  const last = log?.at(-1);
  const fresh = score?.value;

  useEffect(() => {
    if (fresh === undefined || !log || last?.value === fresh) return;
    const id = setTimeout(() => void recordScore(fresh).catch(() => {}), SETTLE_MS);
    return () => clearTimeout(id);
  }, [fresh, log, last?.value]);

  const value = fresh ?? last?.value;
  // The number on screen ends the line, so the two never disagree while a change settles.
  const line = log && value !== undefined ? (last?.value === value ? log : [...log, { at: now, value }]) : [];
  const then = readingAt(line, now - RECENT_DAYS * DAY);
  const by = value !== undefined && then ? movedBy(then.value, value) : 0;
  const span = then ? relativeAge(iso(Math.max(then.at, now - RECENT_DAYS * DAY))) : "";
  const moved = by !== 0 ? `${signed(by)} in ${span}` : line.length > 1 ? `No change in ${span}` : "Tracking from now on";
  const { word, tone } = value === undefined ? { word: "Checking…", tone: "slate" as const } : rating(value);
  const label = value === undefined ? "Overall score: checking" : `Overall score ${value} of 100, ${word}. ${moved}`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        {compact ? (
          <button
            type="button"
            data-tone={tone}
            aria-label={label}
            title={label}
            className="flex h-8 shrink-0 cursor-pointer items-baseline gap-1 rounded-md px-1.5 leading-8 hover:bg-muted"
          >
            <span className="text-lg font-semibold text-tone">{value === undefined ? "–" : <Points value={value} />}</span>
            {by !== 0 && <span className={cn("font-mono text-xs", inkOf(by))}>{signed(by)}</span>}
          </button>
        ) : (
          <button
            type="button"
            data-tone={tone}
            aria-label={label}
            className="block w-full shrink-0 cursor-pointer border-b px-4.5 pt-3.5 pb-3 text-left hover:bg-muted/60 focus-visible:-outline-offset-2"
          >
            <span className="flex items-end gap-3">
              <span className="text-[40px] leading-9 font-semibold tracking-[-0.02em]">
                {value === undefined ? "–" : <Points value={value} />}
              </span>
              <span className="min-w-0 text-[13px] leading-4.5">
                <span className="block font-medium text-tone">{word}</span>
                <span className={cn("block truncate", by ? inkOf(by) : "text-muted-foreground")}>
                  {value === undefined ? "Overall" : moved}
                </span>
              </span>
            </span>
            <Trail line={line} days={RECENT_DAYS} now={now} className="mt-2.5 h-7" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        side={compact ? "bottom" : "right"}
        align="start"
        aria-label="Overall score"
        data-tone={tone}
        className="max-h-(--radix-popover-content-available-height) w-88 space-y-4 overflow-y-auto p-4"
      >
        <Causes score={score} partial={partial} checkedAt={last?.at} onPick={() => setOpen(false)} />
        {line.length > 1 && <History line={line} now={now} />}
      </PopoverContent>
    </Popover>
  );
}

/** The tenth is set small: it's there to show a small fix landing. */
function Points({ value }: { value: number }) {
  const [whole, tenth = "0"] = String(value).split(".");
  return (
    <>
      <FxNumber value={whole} />
      {value < 100 && <span className="text-[0.55em] font-medium tracking-normal text-muted-foreground tabular-nums">.{tenth}</span>}
    </>
  );
}

function Causes({ score, partial, checkedAt, onPick }: { score?: Score; partial: boolean; checkedAt?: number; onPick: () => void }) {
  if (!score)
    return (
      <p className="text-sm text-muted-foreground">
        {checkedAt === undefined ? "The score shows" : `This is the score from ${ago(iso(checkedAt))}. It updates`} once your pull requests,
        issues, alerts and branches have all been checked.
      </p>
    );
  return (
    <section>
      <h2 className="mb-1.5 text-sm font-semibold">{score.causes.length ? "What's holding it down" : "Nothing is open"}</h2>
      {score.causes.length > 0 && (
        <ul className="-mx-2">
          {score.causes.map((c) => (
            <li key={c.id}>
              <AppLink
                href={filterHref(hrefOf(c))}
                onClick={onPick}
                className="flex min-h-7.5 items-center gap-2 rounded-md px-2 py-1 text-[13px] leading-5 hover:bg-muted"
              >
                <span className="w-10 shrink-0 text-right font-mono text-crimson">{c.lost ? signed(-c.lost) : "<0.1"}</span>
                <span className="min-w-0">
                  {c.count} {c.label}
                </span>
              </AppLink>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Out of 100, over everything you triage. Snoozing doesn't change it.
        {partial && " Some alert scanners aren't readable, so their alerts aren't counted."}
      </p>
    </section>
  );
}

const hrefOf = (c: Cause) => (c.repo ? { repo: c.repo } : { queue: c.queue });

function History({ line, now }: { line: Reading[]; now: number }) {
  const [at, setAt] = useState<number>();
  const first = line[0].at;
  // As much as there is, up to what's kept.
  const days = Math.min(SCORE_DAYS, Math.max(1, (now - first) / DAY));
  const shown = at === undefined ? undefined : readingAt(line, at);
  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(now - days * DAY * (1 - (e.clientX - box.left) / box.width));
  };
  return (
    <section className="border-t pt-3">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">Over time</h2>
        <span className="text-xs text-muted-foreground tabular-nums">
          {shown && at !== undefined
            ? `${shown.value} on ${new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
            : `Low ${Math.min(...line.map((r) => r.value))}, high ${Math.max(...line.map((r) => r.value))}`}
        </span>
      </div>
      <div className="relative" onPointerMove={point} onPointerDown={point} onPointerLeave={() => setAt(undefined)}>
        <Trail line={line} days={days} now={now} className="h-16" />
        {at !== undefined && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 w-px bg-line-strong"
            style={{ left: `${Math.min(100, Math.max(0, (1 - (now - at) / (days * DAY)) * 100))}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted-foreground">
        <span>{relativeAge(iso(now - days * DAY))} ago</span>
        <span>Now</span>
      </div>
      <h3 className="mt-3 mb-1 text-xs text-muted-foreground">Latest changes</h3>
      <ul className="text-[13px] leading-6">
        {changes(line)
          .slice(0, 5)
          .map((c) => (
            <li key={c.at} className="flex gap-2">
              <span className={cn("w-10 shrink-0 text-right font-mono", inkOf(c.by))}>{signed(c.by)}</span>
              <span className="tabular-nums">to {c.value}</span>
              <time dateTime={iso(c.at)} title={new Date(c.at).toLocaleString()} className="ml-auto text-muted-foreground">
                {ago(iso(c.at))}
              </time>
            </li>
          ))}
      </ul>
    </section>
  );
}

/** The score as a stepped line: it holds until something changes. Scaled to its own range, so small moves show. */
function Trail({ line, days, now, className }: { line: Reading[]; days: number; now: number; className?: string }) {
  const start = now - days * DAY;
  const from = readingAt(line, start);
  if (!from) return <span aria-hidden className={cn("block", className)} />;
  const shown = [{ ...from, at: Math.max(from.at, start) }, ...line.filter((r) => r.at > Math.max(from.at, start))];
  const values = shown.map((r) => r.value);
  const mid = (Math.min(...values) + Math.max(...values)) / 2;
  const range = Math.max(10, Math.max(...values) - Math.min(...values));
  // `now` ticks once a minute, so the newest reading can be a little past it.
  const x = (at: number) => Math.min(100, ((at - start) / (now - start)) * 100).toFixed(2);
  const y = (v: number) => (50 - ((v - mid) / range) * 84).toFixed(2);
  const path = `M${x(shown[0].at)} ${y(shown[0].value)}${shown
    .slice(1)
    .map((r) => `H${x(r.at)}V${y(r.value)}`)
    .join("")}H100`;
  return (
    <span aria-hidden className={cn("relative block", className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible">
        <path d={path} fill="none" stroke="var(--tone)" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span
        className="absolute right-0 size-2 translate-x-1/2 -translate-y-1/2 rounded-full bg-tone"
        style={{ top: `${y(shown.at(-1)!.value)}%` }}
      />
    </span>
  );
}
