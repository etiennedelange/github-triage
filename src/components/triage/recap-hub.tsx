import type { Recap } from "@/lib/recap";
import { hubView, trace, type HubRepo } from "@/lib/recap-hub";
import { cn } from "@/lib/utils";

const ROW = 44;
const PIN = 11;
/** `width`: the board between the names. The bends need half of it, less the chip, to be as wide as they are deep. */
const WIDE = { rows: 6, width: 360, chip: 100 };
const NARROW = { rows: 4, width: 180, chip: 64 };
type Size = typeof WIDE;

/**
 * While a recap is made: a chip with your repos wired to it, and data running in from the ones being read.
 * Decorative: the status line above says the same in words.
 */
export function RecapHub({ recap, queue }: { recap: Recap; queue: string[] }) {
  return (
    <div aria-hidden className="mt-6 rounded-xl border bg-card px-3 py-6 motion-safe:animate-[appear_0.4s_ease-out] @2xl:px-6">
      <Board recap={recap} queue={queue} size={NARROW} className="@2xl:hidden" />
      <Board recap={recap} queue={queue} size={WIDE} className="hidden @2xl:grid" />
    </div>
  );
}

function Board({ recap, queue, size, className }: { recap: Recap; queue: string[]; size: Size; className: string }) {
  const { repos, done, total, what } = hubView(recap, queue, size.rows * 2);
  const half = Math.ceil(repos.length / 2);
  const left = repos.slice(0, half);
  const right = repos.slice(half);
  const { width, chip } = size;
  const height = Math.max(half * ROW, chip + 32);
  const edge = (width - chip) / 2;
  const busy = repos.some((r) => r.state === "active");
  return (
    <div className={cn("grid items-center", className)} style={{ gridTemplateColumns: `minmax(0,1fr) ${width}px minmax(0,1fr)` }}>
      <Names repos={left} side="left" />
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} fill="none" className="overflow-visible">
        <Traces repos={left} height={height} edge={edge} />
        <g transform={`matrix(-1 0 0 1 ${width} 0)`}>
          <Traces repos={right} height={height} edge={edge} />
        </g>
        <g transform={`translate(${edge} ${(height - chip) / 2})`}>
          <Chip size={chip} busy={busy} />
          <text x={chip / 2} y={chip / 2 - 1} textAnchor="middle" className="fill-foreground text-[15px] font-semibold tabular-nums">
            {done}/{total}
          </text>
          <text x={chip / 2} y={chip / 2 + 14} textAnchor="middle" className="fill-muted-foreground text-xs">
            {chip < 80 ? "done" : what}
          </text>
        </g>
      </svg>
      <Names repos={right} side="right" />
    </div>
  );
}

function Names({ repos, side }: { repos: HubRepo[]; side: "left" | "right" }) {
  return (
    <ul className={cn("min-w-0", side === "left" ? "pr-2.5 text-right" : "pl-2.5")}>
      {repos.map(({ repo, state, words, risky }) => (
        <li
          key={repo}
          style={{ height: ROW }}
          className={cn("flex min-w-0 flex-col justify-center transition-opacity duration-400", state === "waiting" && "opacity-60")}
        >
          <span className="truncate text-[13px] leading-4 font-medium">{repo.split("/")[1]}</span>
          <span className={cn("truncate text-xs leading-4", risky ? "text-crimson" : "text-muted-foreground")}>{words}</span>
        </li>
      ))}
    </ul>
  );
}

function Traces({ repos, height, edge }: { repos: HubRepo[]; height: number; edge: number }) {
  const middle = (repos.length - 1) / 2;
  return repos.map(({ repo, state, risky }, i) => {
    const row = height / 2 + (i - middle) * ROW;
    const d = trace(row, height / 2 + (i - middle) * PIN, edge);
    const active = state === "active";
    return (
      <g key={repo}>
        <path
          d={d}
          strokeWidth={1.5}
          className={cn("transition-[stroke] duration-400", state === "done" ? "stroke-line-strong" : "stroke-border")}
        />
        {active && (
          <path
            d={d}
            pathLength={100}
            strokeWidth={3}
            strokeLinecap="round"
            // Without motion the whole line is lit instead.
            className="stroke-primary motion-safe:animate-[data-in_1.6s_linear_infinite] motion-safe:[stroke-dasharray:5_20]"
            style={{ animationDelay: `${-0.37 * i}s` }}
          />
        )}
        <circle
          cx={0}
          cy={row}
          r={3.5}
          className={cn(
            "transition-[fill] duration-400",
            active ? "fill-primary" : risky ? "fill-crimson" : state === "done" ? "fill-muted-foreground" : "fill-line-strong",
          )}
        />
      </g>
    );
  });
}

function Chip({ size, busy }: { size: number; busy: boolean }) {
  const pins = Array.from({ length: 5 }, (_, i) => size / 2 + (i - 2) * PIN);
  return (
    <>
      {busy && (
        <rect
          x={-7}
          y={-7}
          width={size + 14}
          height={size + 14}
          rx={16}
          className="fill-pink-wash motion-safe:animate-[chip-glow_2.4s_ease-in-out_infinite]"
        />
      )}
      <path d={pins.map((x) => `M${x} -6V0M${x} ${size}v6`).join("")} strokeWidth={2} className="stroke-line-strong" />
      <rect width={size} height={size} rx={10} strokeWidth={1.5} className="fill-card stroke-line-strong" />
      <rect x={7} y={7} width={size - 14} height={size - 14} rx={5} className="stroke-border" />
    </>
  );
}
