import { Activity, ListTodo } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AppLink, filterHref, HEALTH } from "@/client/url";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { QUEUES, RAIL_QUEUES, type Facets, type Filters, type QueueId, type RepoHealth } from "@/lib/workbench";

import { QUEUE_ICON, RepoName } from "./chips";
import { overlay } from "./context";
import { NotificationsToggle } from "./notifications";
import { FxMenu } from "./refresh-button";
import { FxNumber } from "./refresh-fx";

/** Before "All repos". */
const REPOS_SHOWN = 6;

/** Repos and queues. Every count is what its link shows with the other filters as they are. */
export function Rail({
  filters,
  facets,
  repos,
  health,
  unlisted,
  unchecked,
  onHealth,
  inbox,
  children,
}: {
  filters: Filters;
  facets: Facets;
  repos: string[];
  health: Map<string, RepoHealth>;
  /** Open items per repo that the lists don't hold. */
  unlisted: Map<string, number>;
  /** Queues that GitHub hasn't fully answered for: nothing in them isn't the same as none. */
  unchecked: ReadonlySet<QueueId>;
  /** On the Health page, so none of the inbox's filters are on screen. */
  onHealth: boolean;
  /** What the inbox shows with no filters. */
  inbox: number;
  /** Pinned at the bottom. */
  children?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const top = repos.slice(0, all ? undefined : REPOS_SHOWN);
  // The filtered repo is always listed, so there's a way back out of it.
  const shown = filters.repo && !top.includes(filters.repo) ? [...top, filters.repo] : top;
  const queues: QueueId[] = facets.queues.get("snoozed") || filters.queue === "snoozed" ? [...RAIL_QUEUES, "snoozed"] : RAIL_QUEUES;
  const home = !onHealth && filterHref(filters) === "/";
  return (
    <>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2 py-4">
        <nav aria-label="Pages">
          <Item href="/" active={home} count={inbox} icon={<ListTodo aria-hidden className="size-4 shrink-0 text-muted-foreground" />}>
            Inbox
          </Item>
          <Item href={HEALTH} active={onHealth} icon={<Activity aria-hidden className="size-4 shrink-0 text-muted-foreground" />}>
            Health
          </Item>
        </nav>
        <nav aria-labelledby="repos-title">
          <Heading id="repos-title">
            {repos.length} {repos.length === 1 ? "repo" : "repos"}
          </Heading>
          <Item href={filterHref({ ...filters, repo: undefined })} active={!filters.repo && !home && !onHealth} count={facets.allRepos}>
            All repos
          </Item>
          {shown.map((repo) => {
            const state = health.get(repo);
            const rest = unlisted.get(repo) ?? 0;
            const active = filters.repo === repo;
            return (
              <Item
                key={repo}
                href={filterHref({ ...filters, repo: active ? undefined : repo })}
                active={active}
                count={facets.repos.get(repo) ?? 0}
                title={[repo, state?.words, rest && `${rest} more open on GitHub`].filter(Boolean).join(". ")}
                icon={state && <HealthDot health={state} />}
              >
                <RepoName repo={repo} className="text-xs" />
              </Item>
            );
          })}
          {repos.length > REPOS_SHOWN && (
            <button
              type="button"
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className="mt-0.5 h-7 cursor-pointer rounded-md px-2.5 text-xs text-muted-foreground hover:text-foreground"
            >
              {all ? "Show fewer" : `Show all ${repos.length}`}
            </button>
          )}
        </nav>
        <nav aria-labelledby="queues-title">
          <Heading id="queues-title">Queues</Heading>
          {queues.map((q) => {
            const { label, tone } = QUEUES[q];
            const Icon = QUEUE_ICON[q];
            const active = filters.queue === q;
            const count = facets.queues.get(q) ?? 0;
            return (
              <Item
                key={q}
                href={filterHref({ ...filters, queue: active ? undefined : q })}
                active={active}
                count={count}
                unchecked={unchecked.has(q)}
                tone={count ? tone : "slate"}
                icon={<Icon aria-hidden className={cn("size-4 shrink-0", count ? "text-tone" : "text-muted-foreground")} />}
              >
                {label}
              </Item>
            );
          })}
        </nav>
      </div>
      <div className="flex flex-col items-start gap-0.5 border-t px-4.5 py-2.5 text-xs text-muted-foreground">
        {children}
        <NotificationsToggle />
        <FxMenu />
      </div>
    </>
  );
}

const Heading = ({ id, children }: { id: string; children: ReactNode }) => (
  <h2 id={id} className="px-2.5 pb-1.5 text-xs text-muted-foreground">
    {children}
  </h2>
);

function Item({
  href,
  active,
  count,
  unchecked,
  tone = "slate",
  icon,
  title,
  children,
}: {
  href: string;
  active: boolean;
  /** Left out where there's nothing to count. */
  count?: number;
  unchecked?: boolean;
  tone?: string;
  icon?: ReactNode;
  title?: string;
  children: ReactNode;
}) {
  return (
    <AppLink
      href={href}
      data-tone={tone}
      title={title}
      aria-current={active ? "true" : undefined}
      onClick={() => overlay.set(null)}
      className={cn(
        "relative flex h-8 items-center gap-2 rounded-md px-2.5 text-sm hover:bg-muted/60",
        active && "bg-muted font-semibold hover:bg-muted",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && (
        <span
          className={cn(
            "min-w-4 text-right text-[13px] tabular-nums",
            count ? (tone === "slate" ? "text-foreground" : "font-semibold text-tone") : "text-muted-foreground",
          )}
        >
          {unchecked && count === 0 ? (
            <span title="Not checked yet">
              <span aria-hidden>–</span>
              <span className="sr-only">not checked yet</span>
            </span>
          ) : (
            <FxNumber value={count} />
          )}
        </span>
      )}
    </AppLink>
  );
}

const DOT: Record<RepoHealth["state"], string> = {
  bad: "bg-crimson",
  warn: "bg-amber",
  good: "bg-emerald",
  // Hollow: nothing is known to be wrong, but not everything was checked.
  unknown: "border-[1.5px] border-muted-foreground",
};

/** Always labelled with the health in words (the row's title and the screen-reader text). */
function HealthDot({ health }: { health: RepoHealth }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center">
      <span aria-hidden className={cn("size-2 rounded-full", DOT[health.state])} />
      <span className="sr-only">{health.words}</span>
    </span>
  );
}

export function RailSkeleton() {
  return (
    <div aria-hidden className="space-y-2.5 px-4 py-5">
      {Array.from({ length: 14 }, (_, i) => (
        <Skeleton key={i} className={cn("h-5", i === 0 || i === 6 ? "mt-5 w-24 first:mt-0" : "w-full")} />
      ))}
    </div>
  );
}
