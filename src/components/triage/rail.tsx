import { Activity, ListTodo, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AppLink, filterHref, HEALTH } from "@/client/url";
import { Skeleton } from "@/components/ui/skeleton";
import { searchRepos } from "@/lib/search";
import { cn } from "@/lib/utils";
import { QUEUES, RAIL_QUEUES, type Facets, type Filters, type QueueId, type RepoHealth } from "@/lib/workbench";

import { QUEUE_ICON, RepoName } from "./chips";
import { overlay, useWorkbench } from "./context";
import { NotificationsToggle } from "./notifications";
import { FxMenu } from "./refresh-button";
import { FxNumber } from "./refresh-fx";
import { SmallTree } from "./tree";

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
  empty,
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
  /** Everything is closed, the inbox too. */
  empty: boolean;
  /** What the inbox shows with no filters. */
  inbox: number;
  /** Pinned at the bottom. */
  children?: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const { viewer } = useWorkbench();
  // The box goes away when repos do, and a filter you can't see or clear mustn't stay on.
  const searching = repos.length > REPOS_SHOWN && query.trim() !== "";
  const top = repos.slice(0, all ? undefined : REPOS_SHOWN);
  // The filtered repo is always listed, so there's a way back out of it.
  const listed = filters.repo && !top.includes(filters.repo) ? [...top, filters.repo] : top;
  const shown = searching ? searchRepos(repos, query, viewer) : listed;
  const queues: QueueId[] = facets.queues.get("snoozed") || filters.queue === "snoozed" ? [...RAIL_QUEUES, "snoozed"] : RAIL_QUEUES;
  const home = !onHealth && !empty && filterHref(filters) === "/";
  return (
    <>
      {/* Like every pane that scrolls, `relative`: or what is absolute in it (sr-only too) makes the page itself scroll. */}
      <div className="relative min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain scroll-py-2 px-2 py-4">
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
          {repos.length > REPOS_SHOWN && (
            <div className="relative mx-0.5 mb-1.5">
              <Search aria-hidden className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground" />
              <input
                type="search"
                aria-label="Filter repos"
                placeholder="Filter repos…"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 w-full rounded-md border border-field bg-background pr-2 pl-8 text-[13px] pointer-coarse:text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
              />
            </div>
          )}
          <Item
            href={filterHref({ ...filters, repo: undefined })}
            active={!filters.repo && !home && !onHealth && !empty}
            count={facets.allRepos}
          >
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
                icon={state && <RepoTree health={state} />}
              >
                <RepoName repo={repo} className="text-xs" />
              </Item>
            );
          })}
          <p role="status" className={cn("text-xs text-muted-foreground", searching && !shown.length ? "px-2.5 py-1.5" : "sr-only")}>
            {searching && (shown.length ? `${shown.length} matching` : "No repos match")}
          </p>
          {!searching && repos.length > REPOS_SHOWN && (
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

/** A repo has no score of its own, so each state is drawn as a score that looks like it. */
const LOOKS: Record<RepoHealth["state"], number | undefined> = { bad: 38, warn: 60, good: 78, unknown: undefined };

/** Always labelled with the health in words (the row's title and the screen-reader text). */
function RepoTree({ health }: { health: RepoHealth }) {
  return (
    <>
      <SmallTree value={LOOKS[health.state]} className="-mx-0.5 size-5" />
      <span className="sr-only">{health.words}</span>
    </>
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
