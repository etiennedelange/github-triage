import type { CSSProperties } from "react";

import type { Recap } from "@/lib/recap";
import { hubView, trace, type HubRepo } from "@/lib/recap-hub";
import { cn } from "@/lib/utils";

/**
 * `width`: the board between the names. `bend`: how far from the chip the traces turn level, and `corner` how softly.
 * `scale`: how much larger it is all drawn.
 */
const NARROW = { rows: 4, row: 44, pin: 22, width: 188, chip: 92, bend: 9, corner: 2, pins: 3, scale: 1, roomy: false };
const WIDE = { rows: 6, row: 44, pin: 13, width: 380, chip: 112, bend: 16, corner: 5, pins: 5, scale: 1, roomy: true };
/** Its board is shorter, to leave the names room. */
const LARGE = { ...WIDE, width: 330, scale: 1.35 };
type Size = typeof WIDE;

/** A comet: the same head, with ever longer and fainter tails behind it. */
const COMET = [
  { length: 4, width: 3, opacity: 1 },
  { length: 11, width: 2.5, opacity: 0.45 },
  { length: 20, width: 2, opacity: 0.22 },
];
const COMET_SECONDS = 1.9;

/**
 * While a recap is made: a chip with your repos wired to it, and data running in from the ones being read.
 * Decorative: the status line above says the same in words.
 */
export function RecapHub({ recap, queue }: { recap: Recap; queue: string[] }) {
  return (
    <div aria-hidden className="mt-8 motion-safe:animate-[appear_0.4s_ease-out]">
      <Board recap={recap} queue={queue} size={NARROW} className="@2xl:hidden" />
      <Board recap={recap} queue={queue} size={WIDE} className="hidden @2xl:grid @4xl:hidden" />
      <Board recap={recap} queue={queue} size={LARGE} className="hidden @4xl:grid" />
    </div>
  );
}

function Board({ recap, queue, size, className }: { recap: Recap; queue: string[]; size: Size; className: string }) {
  const { repos, done, total, what } = hubView(recap, queue, size.rows * 2);
  const half = Math.ceil(repos.length / 2);
  const left = repos.slice(0, half);
  const right = repos.slice(half);
  const { width, chip, scale, roomy } = size;
  const height = Math.max(half * size.row, chip + 40);
  return (
    <div className={cn("grid items-center", className)} style={{ gridTemplateColumns: `minmax(0,1fr) ${width * scale}px minmax(0,1fr)` }}>
      <Names repos={left} size={size} className="pr-2 text-right" />
      <svg width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} fill="none" className="overflow-visible">
        <Traces repos={left} height={height} size={size} />
        <g transform={`matrix(-1 0 0 1 ${width} 0)`}>
          <Traces repos={right} height={height} size={size} />
        </g>
        <g transform={`translate(${(width - chip) / 2} ${(height - chip) / 2})`}>
          <Chip size={size} done={done} total={total} />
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
        </g>
      </svg>
      <Names repos={right} size={size} className="pl-2" />
    </div>
  );
}

function Names({ repos, size, className }: { repos: HubRepo[]; size: Size; className: string }) {
  return (
    <ul className={cn("min-w-0", className)}>
      {repos.map(({ repo, state, words, short, risky }) => (
        <li
          key={repo}
          style={{ height: size.row * size.scale }}
          className="flex min-w-0 flex-col justify-center motion-safe:*:transition-colors motion-safe:*:duration-400"
        >
          <span
            className={cn(
              "truncate font-medium",
              size === LARGE ? "text-[15px] leading-5" : "text-[13px] leading-4",
              state === "waiting" && "text-muted-foreground",
            )}
          >
            {repo.split("/")[1]}
          </span>
          <span
            className={cn(
              "truncate",
              size === LARGE ? "text-[13px] leading-4.5" : "text-xs leading-4",
              risky ? "text-crimson" : state === "active" ? "text-primary" : "text-muted-foreground",
            )}
          >
            {size.roomy ? words : short}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Traces({ repos, height, size }: { repos: HubRepo[]; height: number; size: Size }) {
  const middle = (repos.length - 1) / 2;
  const edge = (size.width - size.chip) / 2;
  return repos.map(({ repo, state, risky }, i) => {
    const row = height / 2 + (i - middle) * size.row;
    const pin = height / 2 + (i - middle) * size.pin;
    const d = trace(row, pin, edge - size.bend, edge, size.corner);
    const active = state === "active";
    // Repos read together finish one after the other.
    const settle = { transitionDelay: state === "done" ? `${(i % 3) * 0.14}s` : undefined };
    return (
      <g key={repo} className="motion-safe:*:transition-[fill,stroke] motion-safe:*:duration-700">
        <path
          d={d}
          strokeWidth={1.5}
          style={settle}
          // Without motion the whole line is lit instead.
          className={cn(state === "done" ? "stroke-line-strong" : "stroke-border", active && "motion-reduce:stroke-primary")}
        />
        {active &&
          [0, 1].map((nth) =>
            COMET.map(({ length, width, opacity }) => (
              <path
                key={`${nth} ${length}`}
                d={d}
                pathLength={100}
                strokeWidth={width}
                strokeLinecap="round"
                strokeDasharray={`${length} 200`}
                opacity={opacity}
                className="animate-[data-in_var(--takes)_cubic-bezier(0.5,0.05,0.75,0.6)_infinite] stroke-primary motion-reduce:hidden"
                style={
                  {
                    "--length": `${length}px`,
                    "--takes": `${COMET_SECONDS}s`,
                    animationDelay: `${-(nth * COMET_SECONDS) / 2 - (i % 3) * 0.43}s`,
                  } as CSSProperties
                }
              />
            )),
          )}
        <rect
          x={edge - 9}
          y={pin - 2}
          width={9}
          height={4}
          rx={1}
          style={settle}
          className={active ? "fill-primary" : "fill-line-strong"}
        />
        {active && <circle cx={4} cy={row} r={4} className="animate-[ripple_1.8s_ease-out_infinite] stroke-primary motion-reduce:hidden" />}
        <circle
          cx={4}
          cy={row}
          r={3.5}
          strokeWidth={1.5}
          style={settle}
          className={
            active
              ? "fill-primary stroke-primary"
              : state === "waiting"
                ? "fill-background stroke-line-strong"
                : risky
                  ? "fill-crimson stroke-crimson"
                  : "fill-muted-foreground stroke-muted-foreground"
          }
        />
      </g>
    );
  });
}

function Chip({ size: { chip, pin, pins }, done, total }: { size: Size; done: number; total: number }) {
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
        className="stroke-primary motion-safe:transition-[stroke-dashoffset] motion-safe:duration-900 motion-safe:ease-out"
      />
    </>
  );
}
