import { X } from "lucide-react";

import { AppLink, boardHref, type View } from "@/client/url";
import { STATS, statCounts, type Board, type RepoHealth, type Stat } from "@/lib/board";
import { cn } from "@/lib/utils";

import { URGENT } from "./rows";

/** What you're looking at, how much of it needs you, and why: each reason narrows the board to it. */
export function Overview({
  board,
  atLeast,
  complete,
  repo,
  show,
  view,
}: {
  board: Board;
  atLeast: boolean;
  /** False while something may be missing: no all-clear then. */
  complete: boolean;
  repo?: string;
  show?: Stat;
  view: View;
}) {
  const counts = statCounts(board);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  const summary =
    total === 0
      ? complete
        ? "Nothing needs you"
        : "Nothing needs you so far"
      : `${total}${atLeast ? "+" : ""} ${total === 1 && !atLeast ? "thing needs" : "things need"} you`;
  const stats = (Object.keys(STATS) as Stat[]).filter((s) => counts.has(s) || s === show);
  return (
    <div className="space-y-2.5">
      <h1 className="type-wide text-3xl leading-tight font-bold tracking-tight break-words">
        {repo ? (
          <>
            <AppLink href={boardHref({ view })} className="font-normal text-muted-foreground hover:text-foreground hover:underline">
              All repos
            </AppLink>
            <span aria-hidden className="mx-2 font-normal text-muted-foreground">
              /
            </span>
            {repo}
            <span className="ml-4 text-base font-normal tracking-normal text-muted-foreground">{summary}</span>
          </>
        ) : (
          summary
        )}
      </h1>
      {stats.length > 0 && (
        // The more there is of something, the wider its part, once every label fits.
        <nav aria-label="Show only" className="flex flex-wrap gap-0.5 overflow-hidden rounded-md">
          {stats.map((s) => {
            const n = counts.get(s) ?? 0;
            const active = s === show;
            return (
              <AppLink
                key={s}
                href={boardHref({ view, repo, show: active ? undefined : s })}
                aria-current={active ? "true" : undefined}
                style={{ flexGrow: n || 1 }}
                className={cn(
                  "flex h-11 min-w-fit basis-0 items-center gap-2 px-3 text-sm font-medium whitespace-nowrap focus-visible:-outline-offset-4",
                  show && !active
                    ? "bg-muted text-muted-foreground hover:text-foreground"
                    : ["text-urgent-ink hover:brightness-110 focus-visible:outline-urgent-ink", URGENT[STATS[s].tone]],
                )}
              >
                <span className="type-wide text-2xl leading-none font-bold tabular-nums">{n}</span>
                {STATS[s].label[n === 1 ? 0 : 1]}
                {active && <X aria-label="(show everything)" className="ml-auto size-4" />}
              </AppLink>
            );
          })}
        </nav>
      )}
    </div>
  );
}

const DOT: Record<RepoHealth["state"], string> = {
  bad: "bg-destructive",
  warn: "bg-orange",
  good: "bg-success",
  // Hollow: nothing is known to be wrong, but not everything was checked.
  unknown: "border-[1.5px] border-muted-foreground",
};

/** Always beside, or labelled with, the health in words. */
export function HealthDot({ health }: { health: RepoHealth }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[health.state])} />;
}
