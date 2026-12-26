import { useState, use } from "react";

import { AppLink, boardHref, type View } from "@/client/url";
import { NONE_UNLISTED, type RepoLoad } from "@/lib/board";
import { cn } from "@/lib/utils";

import { ViewerContext } from "./rows";

/** Before "All repos": about two lines of them. */
const REPOS_SHOWN = 14;

/** Your repos with how much each holds, busiest first; picking one filters the board. */
export function RepoFilter({ loads, active, view }: { loads: RepoLoad[]; active?: string; view: View }) {
  const [all, setAll] = useState(false);
  const viewer = use(ViewerContext);
  const top = all ? loads : loads.slice(0, REPOS_SHOWN);
  // The filtered repo is always listed, so there's a way back out of it.
  const shown =
    active && !top.some((l) => l.repo === active)
      ? [loads.find((l) => l.repo === active) ?? { repo: active, now: 0, later: 0, unlisted: NONE_UNLISTED }, ...top]
      : top;
  if (shown.length < 2 && !active) return null;
  return (
    <nav aria-label="Filter by repository" className="flex flex-wrap gap-1 text-sm">
      {shown.map(({ repo, now, later, unlisted }) => {
        const [owner, name] = repo.split("/");
        const waiting = later + unlisted.prs + unlisted.issues;
        const label = `${repo}: ${now} ${now === 1 ? "needs" : "need"} you, ${waiting} can wait`;
        return (
          <AppLink
            key={repo}
            href={boardHref({ view, repo: active === repo ? undefined : repo })}
            aria-current={active === repo ? "true" : undefined}
            aria-label={label}
            title={label}
            className={cn(
              "inline-flex h-7 max-w-full items-center gap-1.5 rounded-md border px-2 transition-colors hover:bg-muted",
              active === repo && "border-foreground bg-muted",
              now + waiting === 0 && "text-muted-foreground",
            )}
          >
            <span className="truncate">{owner === viewer ? name : repo}</span>
            {now > 0 && <span className="rounded bg-foreground px-1 text-xs font-medium text-background tabular-nums">{now}</span>}
            {waiting > 0 && <span className="text-xs text-muted-foreground tabular-nums">{waiting}</span>}
          </AppLink>
        );
      })}
      {loads.length > REPOS_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="h-7 cursor-pointer px-2 font-medium text-primary hover:underline"
        >
          {all ? "Show fewer" : `All ${loads.length} repos`}
        </button>
      )}
    </nav>
  );
}
