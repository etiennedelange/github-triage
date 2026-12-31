import { ExternalLink } from "lucide-react";
import { useEffect, useState, type PointerEvent } from "react";

import { Button } from "@/components/ui/button";
import { changes, rating, readingAt, type Change, type Gain, type Reading, whyWords, signed } from "@/lib/score";
import { ago } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { RepoName } from "./chips";
import { useWorkbench } from "./context";
import { ActionButton, itemActions, plainAction } from "./item-actions";
import { Mark } from "./redline";
import { Rolling } from "./rolling";
import { DAY, inkOf, moveSince, SHOWN_DAYS, spanWords, windowOf } from "./score";
import { HealthTree } from "./tree";

/** Of each list. */
const CHANGES_SHOWN = 5;
const GAINS_SHOWN = 5;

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

  // What you clicked to get here may be gone.
  useEffect(() => {
    const stream = document.getElementById("stream");
    stream?.focus({ preventScroll: true });
    stream?.scrollTo({ top: 0 });
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-5 pb-12 @3xl:px-6 @3xl:pt-9 @6xl:px-10">
      <div className="flex flex-col gap-x-10 gap-y-6 @3xl:flex-row @3xl:items-center @5xl:gap-x-14">
        {value !== undefined && <Tree value={value} then={current === moves[0] ? undefined : current} />}
        <div className="min-w-0 flex-1">
          <Verdict line={line} now={now} />
          {moves.length > 0 && <Chart line={line} moves={moves} current={current} onPick={setPicked} now={now} />}
        </div>
      </div>
      <div className="mt-10 grid gap-x-12 gap-y-9 border-t pt-6 @4xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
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

function Tree({ value, then }: { value: number; then?: Change }) {
  return (
    <figure className="mx-auto w-full max-w-64 shrink-0 @3xl:mx-0 @3xl:w-60 @5xl:w-72 @5xl:max-w-none">
      <HealthTree value={then?.value ?? value} className="w-full" />
      <figcaption className="mt-1 min-h-4 text-center text-xs text-muted-foreground">
        {then && `${when(then.at)}: ${rating(then.value).word.toLowerCase()}`}
      </figcaption>
    </figure>
  );
}

/** What the score comes to, in words first: the number says little by itself. */
function Verdict({ line, now }: { line: Reading[]; now: number }) {
  const value = line.at(-1)?.value;
  if (value === undefined)
    return (
      <>
        <h1 className={verdict}>Checking health</h1>
        <p className="mt-1.5 text-base text-muted-foreground">
          The score shows once your pull requests, issues, alerts and branches have all been checked.
        </p>
      </>
    );
  const age = now - line[0].at;
  const moves = [SHOWN_DAYS, 1]
    .filter((days, i) => !i || age > days * DAY)
    .map((days) => {
      const by = moveSince(line, now - days * DAY);
      return `${by ? `${by > 0 ? "up" : "down"} ${Math.abs(by)}` : "level"} in ${days === 1 ? "24 hours" : spanWords(Math.min(age, days * DAY))}`;
    })
    .join(", ");
  const { word, tone } = rating(value);
  const [whole, tenth] = value.toFixed(1).split(".");
  return (
    <>
      <h1 data-tone={tone} className={cn(verdict, "text-tone")}>
        {word}
      </h1>
      <p className="mt-1.5 text-base text-muted-foreground">
        <span className="font-medium text-foreground">
          <span className="sr-only">{value}</span>
          <span aria-hidden>
            <Rolling value={whole} />
            {value < 100 && (
              <>
                .<Rolling value={tenth} />
              </>
            )}
          </span>{" "}
          out of 100
        </span>
        {line.length > 1 ? `, ${moves}.` : ". A line grows here as things are opened and cleared."}
      </p>
    </>
  );
}
const verdict = "text-3xl leading-9 font-semibold tracking-[-0.015em]";

/** The line has this many places to turn, so a busy hour is one turn and not a knot of them. */
const TURNS = 72;

/** The score over the last month. The rows below say what moved it; the dot is the one you're at. */
function Chart({
  line,
  moves,
  current,
  onPick,
  now,
}: {
  line: Reading[];
  moves: Change[];
  current?: Change;
  onPick: (at?: number) => void;
  now: number;
}) {
  const { start, shown, x } = windowOf(line, now);
  const value = line.at(-1)!.value;
  // Each stretch by what it ended on. The first is where it started.
  const values = Array.from({ length: TURNS + 1 }, (_, i) =>
    i === TURNS ? value : i ? readingAt(shown, start + ((now - start) * i) / TURNS)!.value : shown[0].value,
  );
  const [min, max] = [Math.min(...values), Math.max(...values)];
  // At least ten points high, so a tenth doesn't look like a cliff.
  const pad = Math.max(1.5, (10 - (max - min)) / 2);
  const y = (v: number) => ((max + pad - v) / (max - min + 2 * pad)) * 100;
  const w = 100 / TURNS;
  const curve = values
    .slice(1)
    .map((v, i) => {
      const [from, to] = [i * w, (i + 1) * w];
      const mid = (from + to) / 2;
      return v === values[i] ? `H${to}` : `C${mid} ${y(values[i])} ${mid} ${y(v)} ${to} ${y(v)}`;
    })
    .join("");
  const path = `M0 ${y(values[0])}${curve}`;
  // On the line, where the turn that holds this change is done.
  const turn = current && Math.min(TURNS, Math.ceil(x(current.at) / w));

  const point = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * 100;
    const nearest = moves.toSorted((a, b) => Math.abs(x(a.at) - at) - Math.abs(x(b.at) - at))[0];
    if (nearest) onPick(nearest.at);
  };
  return (
    <div className="mt-6">
      <div
        role="img"
        aria-label={`The score over ${spanWords(now - start)}: from ${shown[0].value} to ${value}, lowest ${min}, highest ${max}`}
        className="relative h-32 border-b @3xl:h-40"
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={(e) => e.pointerType === "mouse" && onPick()}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
          <path d={`${path}V100H0Z`} className="fill-muted-foreground/10" />
          <path
            d={path}
            fill="none"
            className="stroke-muted-foreground"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {turn !== undefined && (
          <span
            data-tone={current!.by > 0 ? "emerald" : "crimson"}
            className="absolute size-2.5 -translate-1/2 rounded-full bg-tone ring-4 ring-background"
            style={{ left: `${turn * w}%`, top: `${y(values[turn])}%` }}
          />
        )}
      </div>
      <div className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground tabular-nums">
        <span>{spanWords(now - start)} ago</span>
        {current && (
          <span>
            {when(current.at)}: {current.from} to {current.value}
          </span>
        )}
        <span>Now</span>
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
          <li
            key={c.settling ? "settling" : c.at}
            data-news={isNew(c) ? "moved" : undefined}
            data-tone={c.by > 0 ? "emerald" : "crimson"}
            className="relative py-0.5"
          >
            {isNew(c) && <Mark kind="new" className="absolute top-2 -left-3.5" />}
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
      {moves.length > CHANGES_SHOWN && <ShowAll all={all} count={moves.length} onClick={() => setAll(!all)} />}
    </section>
  );
}

const ShowAll = ({ all, count, onClick }: { all: boolean; count: number; onClick: () => void }) => (
  <button
    type="button"
    aria-expanded={all}
    onClick={onClick}
    className="mt-1 ml-13 h-8 cursor-pointer rounded-md px-2 text-xs text-muted-foreground hover:text-foreground"
  >
    {all ? "Show fewer" : `Show all ${count}`}
  </button>
);

function Gains({ gains }: { gains?: Gain[] }) {
  const [all, setAll] = useState(false);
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
        {gains?.slice(0, all ? undefined : GAINS_SHOWN).map((gain) => {
          const { by, item } = gain;
          const repo = gain.item ? gain.item.repo : gain.repo.repo;
          const branch = gain.repo?.branch;
          const action = item && itemActions(item, workbench).find((a) => !a.inspectorOnly);
          return (
            <li key={item?.id ?? repo} className="flex min-h-11 items-center gap-3 py-2">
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
                ? action && <ActionButton action={action} item={item} plain />
                : branch && (
                    <Button size="xs" variant="link" className={plainAction} asChild>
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
      {gains && gains.length > GAINS_SHOWN && <ShowAll all={all} count={gains.length} onClick={() => setAll(!all)} />}
    </section>
  );
}
