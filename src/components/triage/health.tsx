import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import { changes, rating, type Change, type Gain, type Reading, whyWords, signed } from "@/lib/score";
import { ago } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { RepoName } from "./chips";
import { useWorkbench } from "./context";
import { ActionButton, itemActions } from "./item-actions";
import { DAY, inkOf, moveSince, pastLarge, Points, SHOWN_DAYS, spanWords, windowOf } from "./score";
import { HealthTree } from "./tree";

const CHANGES_SHOWN = 8;
const GAINS_SHOWN = 6;

const iso = (at: number) => new Date(at).toISOString();
const when = (at: number) => new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/**
 * How everything is doing, always about everything: where the score has been, what moved it and
 * what would lift it most. `gains`: undefined until everything has been checked.
 */
export function Health({ line, gains, partial, now }: { line: Reading[]; gains?: Gain[]; partial: boolean; now: number }) {
  const { start } = windowOf(line, now);
  const moves = changes(line).filter((c) => c.at > start);
  const [picked, setPicked] = useState<number>();
  const value = line.at(-1)?.value;
  // It moved while you were looking at an earlier change: back to now, so you see it happen.
  const [latest, setLatest] = useState(value);
  if (latest !== value) {
    setLatest(value);
    setPicked(undefined);
  }
  const current = moves.find((c) => c.at === picked) ?? moves[0];
  const [openedAt] = useState(() => Date.now());
  const isNew = (c: Change) => !c.settling && c.at > openedAt;
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stream = document.getElementById("stream");
    // What you clicked to get here is gone.
    stream?.focus({ preventScroll: true });
    stream?.scrollTo({ top: 0 });
    const seen = new IntersectionObserver(([e]) => pastLarge.set(!e.isIntersecting), { root: stream });
    seen.observe(top.current!);
    return () => {
      seen.disconnect();
      pastLarge.set(false);
    };
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-5 pb-12 @3xl:px-6 @3xl:pt-9 @6xl:px-10">
      <div ref={top}>
        <Headline line={line} moves={moves} now={now} />
        <Chart line={line} moves={moves} current={current} onPick={setPicked} now={now} isNew={isNew} />
      </div>
      <div className="mt-8 grid gap-x-12 gap-y-9 border-t pt-6 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Moves moves={moves} current={current} onPick={setPicked} isNew={isNew} />
        <Gains gains={gains} />
      </div>
      <p className="mt-9 text-xs text-muted-foreground">
        Out of 100, over everything you triage except unassigned issues. Snoozing doesn't change it. Changes are recorded while GitHub
        Triage is open.
        {partial && " Some alert scanners aren't readable, so their alerts aren't counted."}
      </p>
    </div>
  );
}

function Headline({ line, moves, now }: { line: Reading[]; moves: Change[]; now: number }) {
  const age = now - (line[0]?.at ?? now);
  const by = moveSince(line, now - SHOWN_DAYS * DAY);
  const span = spanWords(Math.min(age, SHOWN_DAYS * DAY));
  const recent = [1, 7]
    .filter((days) => age > days * DAY)
    .map((days) => {
      const d = moveSince(line, now - days * DAY);
      return `${d ? `${d > 0 ? "up" : "down"} ${Math.abs(d)}` : "no change"} in ${days === 1 ? "24 hours" : `${days} days`}`;
    })
    .join(", ");
  return (
    <>
      <h1 className="text-2xl leading-8 font-semibold tracking-[-0.01em]">
        {!line.length
          ? "Checking health"
          : !moves.length
            ? "Tracking health from now on"
            : by
              ? `Health is ${by > 0 ? "up" : "down"} ${Math.abs(by)} ${Math.abs(by) === 1 ? "point" : "points"} in ${span}`
              : `Health is level over ${span}`}
      </h1>
      <p className="mt-0.5 text-sm text-muted-foreground">
        {!line.length
          ? "The score shows once your pull requests, issues, alerts and branches have all been checked."
          : recent
            ? `${recent[0].toUpperCase()}${recent.slice(1)}.`
            : "The line below grows as things are opened and cleared."}
      </p>
    </>
  );
}

/** A round step that gives two to five gridlines. */
const stepFor = (range: number) => [2, 5, 10, 20].find((s) => range / s <= 4) ?? 25;

/** The score over the last month, each rise in green and each drop in red. The rows below say the same in words. */
function Chart({
  line,
  moves,
  current,
  onPick,
  now,
  isNew,
}: {
  line: Reading[];
  moves: Change[];
  current?: Change;
  onPick: (at?: number) => void;
  now: number;
  isNew: (c: Change) => boolean;
}) {
  const { start, shown, x } = windowOf(line, now);
  const value = line.at(-1)?.value;
  if (value === undefined) return null;
  const { word, tone } = rating(value);
  const values = shown.map((r) => r.value);
  const [min, max] = [Math.min(...values), Math.max(...values)];
  // At least ten points high, so a tenth doesn't look like a cliff.
  const pad = Math.max(1.5, (10 - (max - min)) / 2);
  const low = Math.max(0, min - pad);
  const high = Math.min(100, max + pad);
  const y = (v: number) => ((high - v) / (high - low)) * 100;
  const step = stepFor(high - low);
  const ticks = Array.from({ length: Math.floor(high / step) + 1 }, (_, i) => i * step).filter((t) => t >= low);

  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * 100;
    const nearest = moves.toSorted((a, b) => Math.abs(x(a.at) - at) - Math.abs(x(b.at) - at))[0];
    if (nearest) onPick(nearest.at);
  };
  return (
    <div className="mt-5 flex flex-col gap-4 @3xl:flex-row @3xl:gap-5">
      <figure className="mx-auto w-full max-w-72 shrink-0 @3xl:w-60 @5xl:w-76 @5xl:max-w-none">
        <HealthTree value={current && current !== moves[0] ? current.value : value} className="w-full" />
        <figcaption className="mt-1 text-center text-xs text-muted-foreground">
          {current && current !== moves[0] ? `${when(current.at)}: ${current.value}, ${rating(current.value).word.toLowerCase()}` : "Now"}
        </figcaption>
      </figure>
      <div className="min-w-0 flex-1">
        <div
          role="img"
          aria-label={`The score over ${spanWords(now - start)}: from ${shown[0].value} to ${value}, lowest ${min}, highest ${max}`}
          className="relative ml-8 h-44 @3xl:h-64"
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={(e) => e.pointerType === "mouse" && onPick()}
        >
          {ticks.map((t) => (
            <span key={t} className="absolute inset-x-0 border-t" style={{ top: `${y(t)}%` }}>
              <span className="absolute right-full mr-2.5 -translate-y-1/2 text-xs text-muted-foreground tabular-nums">{t}</span>
            </span>
          ))}
          <div className="absolute inset-0" style={{ viewTransitionName: "score-line" }}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible" fill="none">
              {shown.map((r, i) => (
                <path
                  key={r.at}
                  d={`M${x(r.at)} ${y(r.value)}H${i + 1 < shown.length ? x(shown[i + 1].at) : 100}`}
                  className="stroke-muted-foreground"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {moves.map((c) => (
                <path
                  key={c.at}
                  d={`M${x(c.at)} ${y(c.from)}V${y(c.value)}`}
                  className={cn(c.by > 0 ? "stroke-emerald" : "stroke-crimson", isNew(c) && "step-in")}
                  strokeWidth={c === current ? 6 : 2.5}
                  strokeLinecap="square"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          </div>
        </div>
        <div className="mt-2.5 ml-8 flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
          <span>{spanWords(now - start)} ago</span>
          {current && (
            <span className="text-foreground">
              {when(current.at)}: {current.from} to {current.value}
            </span>
          )}
          <span>Now</span>
        </div>
      </div>
      {/* Beside the end of the line when there's room. */}
      <div className="relative shrink-0 @max-3xl:order-first @3xl:w-32">
        <div
          data-tone={tone}
          className="flex items-baseline gap-3 @3xl:absolute @3xl:block @3xl:-translate-y-7"
          style={{ top: `calc(${Math.min(80, y(value))}% * 0.9)` }}
        >
          <Points value={value} className="text-[52px] leading-14 tracking-[-0.02em]" name />
          <p className="text-sm font-medium text-tone">{word}</p>
        </div>
      </div>
    </div>
  );
}

function Moves({
  moves,
  current,
  onPick,
  isNew,
}: {
  moves: Change[];
  current?: Change;
  onPick: (at?: number) => void;
  isNew: (c: Change) => boolean;
}) {
  const [all, setAll] = useState(false);
  // What you point at in the chart is always listed.
  const shown = all ? moves : moves.filter((c, i) => i < CHANGES_SHOWN || c === current);
  return (
    <section aria-labelledby="moves-title">
      <h2 id="moves-title" className="mb-2 text-base font-semibold">
        What moved it
      </h2>
      {moves.length === 0 && <p className="text-sm text-muted-foreground">Nothing yet. Each change shows here with its cause.</p>}
      <ul onPointerLeave={(e) => e.pointerType === "mouse" && onPick()}>
        {shown.map((c) => (
          <li key={c.settling ? "settling" : c.at} data-live={isNew(c) || undefined} className="border-t py-1">
            <button
              type="button"
              aria-pressed={c === current}
              onClick={() => onPick(c.at)}
              onPointerEnter={() => onPick(c.at)}
              onFocus={() => onPick(c.at)}
              className={cn(
                "flex min-h-9 w-full cursor-pointer items-baseline gap-3 rounded-md py-2 pr-2 text-left focus-visible:-outline-offset-2",
                c === current && "bg-muted",
              )}
            >
              <span className={cn("w-12 shrink-0 text-right font-mono text-[13px]", inkOf(c.by))}>{signed(c.by)}</span>
              <span className={cn("min-w-0 flex-1 text-sm break-words", !c.why?.length && "text-muted-foreground")}>{whyWords(c)}</span>
              <time dateTime={iso(c.at)} title={when(c.at)} className="shrink-0 text-xs text-muted-foreground">
                {ago(iso(c.at))}
              </time>
            </button>
          </li>
        ))}
      </ul>
      {moves.length > CHANGES_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-1 ml-13 h-8 cursor-pointer rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
        >
          {all ? "Show fewer" : `Show all ${moves.length}`}
        </button>
      )}
    </section>
  );
}

function Gains({ gains }: { gains?: Gain[] }) {
  const workbench = useWorkbench();
  return (
    <section aria-labelledby="gains-title">
      <h2 id="gains-title" className="mb-2 text-base font-semibold">
        Biggest gains left
      </h2>
      {!gains?.length && (
        <p className="text-sm text-muted-foreground">
          {gains ? "Nothing left that would lift it." : "Shows once your pull requests, issues, alerts and branches have all been checked."}
        </p>
      )}
      <ul>
        {gains?.slice(0, GAINS_SHOWN).map((gain) => {
          const { by, item } = gain;
          const repo = gain.item ? gain.item.repo : gain.repo.repo;
          const branch = gain.repo?.branch;
          const action = item && itemActions(item, workbench).find((a) => !a.inspectorOnly);
          return (
            <li key={item?.id ?? repo} className="flex min-h-11 items-center gap-3 border-t py-2.5">
              <span className="w-12 shrink-0 self-start text-right font-mono text-[13px] leading-5 text-emerald">{signed(by)}</span>
              <div className="min-w-0 flex-1">
                {item ? (
                  <button
                    type="button"
                    onClick={() => workbench.jump(item.id)}
                    className="-my-0.5 block max-w-full cursor-pointer py-0.5 text-left text-sm font-medium break-words hover:underline"
                  >
                    {item.title}
                  </button>
                ) : (
                  <p className="text-sm font-medium break-words">Fix {branch?.name}, its checks are failing</p>
                )}
                <RepoName repo={repo} className="text-xs text-muted-foreground" />
              </div>
              {item
                ? action && <ActionButton action={action} item={item} />
                : branch && (
                    <Button size="xs" variant="outline" asChild>
                      <a
                        href={`https://github.com/${repo}/commits/${branch.name}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`View commits: ${repo} ${branch.name} (opens a new tab)`}
                      >
                        View commits
                        <ExternalLink data-icon="inline-end" className="opacity-80" />
                      </a>
                    </Button>
                  )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
