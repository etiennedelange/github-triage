import { useEffect, useRef, useState, type CSSProperties } from "react";

import type { Making, Recap } from "@/lib/recap";
import { hubView, places, trace, type HubRepo } from "@/lib/recap-hub";
import { cn } from "@/lib/utils";

/**
 * `rows`: wires a side. `bend`: how far from the chip they turn level, and `corner` how softly. `pitch`: between two
 * lights on a wire, less once they don't fit.
 */
const NARROW = { rows: 5, row: 30, pin: 15, width: 340, chip: 92, bend: 9, corner: 2, pins: 3, pitch: 24, light: 3.6 };
const WIDE = { rows: 6, row: 36, pin: 13, width: 640, chip: 112, bend: 16, corner: 5, pins: 5, pitch: 44, light: 4.6 };
type Size = typeof WIDE;

/** A comet: the same head, with ever longer and fainter tails behind it. */
const COMET = [
  { length: 5, width: 3, opacity: 1 },
  { length: 11, width: 2.5, opacity: 0.45 },
  { length: 17, width: 2, opacity: 0.22 },
];
/** How long the last one, sent when a repo is done, takes to reach the chip. */
const LAST_MS = 650;
/** How long a count stands that nothing would otherwise leave up: the last repo read, and the last of all. */
const BEAT_MS = 700;

/**
 * While a recap is made: a chip with a light for each of your repos wired to it, and data running in from the ones being
 * read. Lights have no names, so it stays the same size however many there are. The larger the light, the more changed.
 * Decorative: the status line above says the same in words, and what was found is listed below by name.
 * `onSettled`: it's done, and the last count has been up for a moment.
 */
export function RecapHub({ recap, making, onSettled }: { recap: Recap; making: Making; onSettled: () => void }) {
  return (
    <div aria-hidden className="mt-8 motion-safe:animate-[appear_0.4s_ease-out]">
      <Board recap={recap} making={making} onSettled={onSettled} size={NARROW} className="mx-auto max-w-md @2xl:hidden" />
      <Board recap={recap} making={making} onSettled={onSettled} size={WIDE} className="hidden @2xl:block" />
    </div>
  );
}

function Board({
  recap,
  making,
  onSettled,
  size,
  className,
}: {
  recap: Recap;
  making: Making;
  onSettled: () => void;
  size: Size;
  className: string;
}) {
  const { repos, ...count } = hubView(recap, making);
  const { rows, cols, at } = places(repos.length, size.rows);
  const { width, chip } = size;
  const height = Math.max(rows * size.row, chip + 40);
  const edge = (width - chip) / 2;
  const middle = (rows - 1) / 2;
  const rowAt = (row: number) => height / 2 + (row - middle) * size.row;
  const pinAt = (row: number) => height / 2 + (row - middle) * size.pin;
  // Lights sit where every wire is still level. Every other row is half a step out.
  const inner = edge - size.bend - size.corner - middle * (size.row - size.pin) - size.light;
  const pitch = Math.min(size.pitch, (inner - size.light * 2) / Math.max(cols - 0.5, 1));
  const lightAt = (row: number, col: number) => inner - (col + (row % 2) / 2) * pitch;
  const largest = Math.min(size.light, pitch * 0.42);

  const side = (which: "left" | "right") => {
    const mine = repos.flatMap((repo, i) => (at[i].side === which ? [{ repo, i, ...at[i] }] : []));
    return (
      <>
        {Array.from({ length: rows }, (_, row) => {
          const on = mine.filter((m) => m.row === row);
          if (!on.length) return null;
          const x = lightAt(row, Math.max(...on.map((m) => m.col)));
          const d = trace(rowAt(row), pinAt(row), edge - size.bend, edge, size.corner, x);
          return (
            <Wire
              key={row}
              d={d}
              edge={edge}
              pin={pinAt(row)}
              lit={on.filter((m) => m.repo.state === "done").length / on.length}
              active={on.some((m) => m.repo.state === "active")}
            />
          );
        })}
        {mine.map(({ repo, i, row, col }) => {
          const x = lightAt(row, col);
          return (
            <Light
              key={repo.repo}
              repo={repo}
              i={i}
              x={x}
              y={rowAt(row)}
              largest={largest}
              d={trace(rowAt(row), pinAt(row), edge - size.bend, edge, size.corner, x)}
            />
          );
        })}
      </>
    );
  };

  return (
    <svg viewBox={`0 0 ${width} ${height}`} fill="none" className={cn("w-full overflow-visible", className)}>
      {side("left")}
      <g transform={`matrix(-1 0 0 1 ${width} 0)`}>{side("right")}</g>
      <g transform={`translate(${edge} ${(height - chip) / 2})`}>
        <Chip size={size} {...count} read={recap.read} repos={recap.total} over={recap.state === "done"} onSettled={onSettled} />
      </g>
    </svg>
  );
}

/** Brighter the more of its repos are done. */
function Wire({ d, edge, pin, lit, active }: { d: string; edge: number; pin: number; lit: number; active: boolean }) {
  return (
    <g className="motion-safe:*:transition-[fill,opacity] motion-safe:*:duration-700">
      <path d={d} strokeWidth={1.5} className="stroke-border" />
      <path d={d} strokeWidth={1.5} opacity={lit} className="stroke-line-strong" />
      <rect x={edge - 9} y={pin - 2} width={9} height={4} rx={1} className={active ? "fill-primary" : "fill-line-strong"} />
    </g>
  );
}

function Light({ repo, i, x, y, d, largest }: { repo: HubRepo; i: number; x: number; y: number; d: string; largest: number }) {
  const { state, risky, changes, words } = repo;
  const active = state === "active";
  // Those already done when the page opened stay still.
  const [begun, setBegun] = useState(state !== "done");
  if (!begun && state !== "done") setBegun(true);
  const landing = begun && state === "done";
  // No two alike, so they never run in step.
  const odd = (i * 0.618) % 1;
  const seconds = 1.5 + odd * 0.8;
  const size = state !== "done" ? 0.7 : changes || risky ? Math.min(1, 0.65 + Math.log2(1 + changes) * 0.1) : 0.45;
  return (
    <g>
      <title>{`${repo.repo}: ${words}`}</title>
      {active && [0, 1].map((nth) => <Comet key={nth} d={d} seconds={seconds} delay={-(nth / 2 + odd) * seconds} />)}
      {active && <circle cx={x} cy={y} r={4} className="animate-[ripple_1.8s_ease-out_infinite] stroke-primary motion-reduce:hidden" />}
      {landing && <Comet d={d} last risky={risky} />}
      {landing && risky && (
        <circle
          cx={x}
          cy={y}
          r={4}
          opacity={0}
          strokeWidth={2}
          className="animate-[ripple_0.8s_ease-out_3] stroke-crimson motion-reduce:hidden"
        />
      )}
      {/* Easier to point at than the light itself. */}
      <circle cx={x} cy={y} r={largest * 1.8} fill="transparent" />
      <circle
        cx={x}
        cy={y}
        r={largest}
        strokeWidth={1.5 / size}
        style={{ transform: `scale(${size})` }}
        className={cn(
          "origin-center [transform-box:fill-box] motion-safe:transition-[fill,stroke,transform] motion-safe:duration-500",
          active
            ? "fill-primary stroke-primary"
            : state === "waiting"
              ? "fill-background stroke-line-strong"
              : risky
                ? "fill-crimson stroke-crimson"
                : "fill-muted-foreground stroke-muted-foreground",
        )}
      />
    </g>
  );
}

/** Runs along `d` over and over, or once if it's the `last`. */
function Comet({ d, seconds, delay, last, risky }: { d: string; seconds?: number; delay?: number; last?: boolean; risky?: boolean }) {
  return COMET.map(({ length, width, opacity }) => (
    <path
      key={length}
      d={d}
      pathLength={100}
      strokeWidth={last ? width + 1 : width}
      strokeLinecap="round"
      strokeDasharray={`${length} 200`}
      // Past the end, where it stays once it has run.
      strokeDashoffset={-120}
      opacity={opacity}
      className={cn(
        "motion-reduce:hidden",
        risky ? "stroke-crimson" : "stroke-primary",
        last ? "animate-[data-in_var(--takes)_ease-in]" : "animate-[data-in_var(--takes)_cubic-bezier(0.5,0.05,0.75,0.6)_infinite]",
      )}
      style={
        {
          "--length": `${length}px`,
          "--takes": last ? `${LAST_MS}ms` : `${seconds}s`,
          animationDelay: delay === undefined ? undefined : `${delay}s`,
        } as CSSProperties
      }
    />
  ));
}

type Count = { done: number; total: number; what: string };

/** Counts a repo once its last comet has arrived. `read`, of `repos`: how far the reading got, to end on before the reviews. */
function Chip({
  size: { chip, pin, pins },
  read,
  repos,
  over,
  onSettled,
  ...now
}: Count & { size: Size; read: number; repos: number; over: boolean; onSettled: () => void }) {
  const [{ done, total, what }, setShown] = useState<Count>({ done: now.done, total: now.total, what: now.what });
  const was = useRef(now.what);
  /** When the count before this one has had its turn. */
  const free = useRef(0);
  useEffect(() => {
    // Not cancelled by the next one: each lands by itself, in turn.
    const show = (count: Count, after: number) => {
      free.current = Math.max(Date.now() + LAST_MS, free.current + after);
      setTimeout(() => setShown(count), free.current - Date.now());
    };
    // The last repo is read and the reviews begin in one go.
    const turned = was.current === "read" && now.what === "reviewed";
    if (turned) show({ done: read, total: repos, what: "read" }, 0);
    was.current = now.what;
    show({ done: now.done, total: now.total, what: now.what }, turned ? BEAT_MS : 0);
  }, [now.done, now.total, now.what, read, repos]);
  useEffect(() => {
    if (!over) return;
    const timer = setTimeout(onSettled, Math.max(LAST_MS, free.current - Date.now()) + BEAT_MS);
    return () => clearTimeout(timer);
  }, [over, onSettled]);
  const roomy = chip > 100;
  const at = Array.from({ length: pins }, (_, i) => chip / 2 + (i - (pins - 1) / 2) * pin);
  const [from, to, r] = [8, chip - 8, 8];
  // From the top's middle, clockwise.
  const ring = `M${chip / 2} ${from}H${to - r}Q${to} ${from} ${to} ${from + r}V${to - r}Q${to} ${to} ${to - r} ${to}H${from + r}Q${from} ${to} ${from} ${to - r}V${from + r}Q${from} ${from} ${from + r} ${from}Z`;
  return (
    <>
      <path d={at.map((x) => `M${x} -8V0M${x} ${chip}v8`).join("")} strokeWidth={3} className="stroke-line-strong" />
      {done > 0 && (
        // A new one each time a repo is done, so it plays again.
        <rect
          key={done}
          width={chip}
          height={chip}
          rx={14}
          strokeWidth={2}
          opacity={0}
          className="origin-center animate-[chip-pulse_1.1s_ease-out] stroke-primary [transform-box:fill-box] motion-reduce:hidden"
        />
      )}
      <rect width={chip} height={chip} rx={14} strokeWidth={1.5} className="fill-card stroke-line-strong" />
      <path d={ring} strokeWidth={2.5} className="stroke-border" />
      <path
        d={ring}
        pathLength={100}
        strokeWidth={2.5}
        strokeDasharray="100 100"
        style={{ strokeDashoffset: 100 - (done / Math.max(total, 1)) * 100 }}
        className="stroke-primary motion-safe:transition-[stroke-dashoffset] motion-safe:duration-500 motion-safe:ease-out"
      />
      <text
        x={chip / 2}
        y={chip / 2 + 4}
        textAnchor="middle"
        className={cn("fill-foreground font-semibold tabular-nums", roomy ? "text-3xl" : "text-[26px]")}
      >
        {done}
      </text>
      <text x={chip / 2} y={chip / 2 + (roomy ? 23 : 19)} textAnchor="middle" className="fill-muted-foreground text-xs">
        of {total}
        {roomy && ` ${what}`}
      </text>
    </>
  );
}
