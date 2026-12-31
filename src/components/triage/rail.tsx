import { Activity, GitCommitHorizontal, ListTodo, Search } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AppLink, CHANGES, filterHref, HEALTH, type Page } from "@/client/url";
import { Skeleton } from "@/components/ui/skeleton";
import { searchRepos } from "@/lib/search";
import { cn } from "@/lib/utils";
import { QUEUES, RAIL_QUEUES, type Facets, type Filters, type QueueId, type RepoHealth } from "@/lib/workbench";

import { QUEUE_ICON, RepoName } from "./chips";
import { overlay, useWorkbench } from "./context";
import { FoldButton, folded, setOpen, Unfold } from "./fold";
import { NotificationsToggle } from "./notifications";
import { SmallTree } from "./tree";
import { RunRows, RunSection, useShownRuns } from "./workflows";

/** Before "All repos". */
const REPOS_SHOWN = 6;

/** Queues and repos. Every count is what its link shows with the other filters as they are. */
export function Rail({
  filters,
  facets,
  repos,
  health,
  unlisted,
  unchecked,
  page,
  empty,
  unfiltered,
  onPick,
}: {
  filters: Filters;
  facets: Facets;
  repos: string[];
  health: Map<string, RepoHealth>;
  /** Open items per repo that the lists don't hold. */
  unlisted: Map<string, number>;
  /** Queues that GitHub hasn't fully answered for: nothing in them isn't the same as none. */
  unchecked: ReadonlySet<QueueId>;
  /** On a page of its own, so none of the inbox's filters are on screen. */
  page?: Page;
  /** Everything is closed, the inbox too. */
  empty: boolean;
  /** The same with no filters on. */
  unfiltered: Facets;
  /** You went somewhere, so there's something to read again. */
  onPick: () => void;
}) {
  const [all, setAll] = useState(false);
  const [allQueues, setAllQueues] = useState(false);
  const [query, setQuery] = useState("");
  const { viewer } = useWorkbench();
  const shut = folded.useValue();
  const urgent = facets.queues.get("emergency") ?? 0;
  // The box goes away when repos do or the list is folded, and a filter you can't see or clear mustn't stay on.
  const searching = all && repos.length > REPOS_SHOWN && query.trim() !== "";
  const top = repos.slice(0, all ? undefined : REPOS_SHOWN);
  // The filtered repo is always listed, so there's a way back out of it.
  const listed = filters.repo && !top.includes(filters.repo) ? [...top, filters.repo] : top;
  const shown = searching ? searchRepos(repos, query, viewer) : listed;
  const queues: QueueId[] = unfiltered.queues.get("snoozed") || filters.queue === "snoozed" ? [...RAIL_QUEUES, "snoozed"] : RAIL_QUEUES;
  // Nothing in them, and GitHub has said so. The one you're in always stays. Filters don't count: a queue that folds
  // away when you pick a repo would move the repos under your pointer.
  const isIdle = (q: QueueId) => !unfiltered.queues.get(q) && !unchecked.has(q) && filters.queue !== q;
  const idle = queues.filter(isIdle).length;
  const shownQueues = allQueues ? queues : queues.filter((q) => !isIdle(q));
  const home = !page && !empty && filterHref(filters) === "/";
  return (
    <>
      {/* Like every pane that scrolls, `relative`: or what is absolute in it (sr-only too) makes the page itself scroll. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div
        onClick={(e) => (e.target as HTMLElement).closest("a:not([target])") && onPick()}
        className="relative min-h-0 flex-1 space-y-7 overflow-y-auto overscroll-contain scroll-py-2 px-2.5 py-4"
      >
        <nav aria-label="Pages">
          <Item
            href="/"
            active={home}
            count={unfiltered.visible.length}
            icon={<ListTodo aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
          >
            Inbox
          </Item>
          <Item href={HEALTH} active={page === HEALTH} icon={<Activity aria-hidden className="size-4 shrink-0 text-muted-foreground" />}>
            Health
          </Item>
          <Item
            href={CHANGES}
            active={page === CHANGES}
            icon={<GitCommitHorizontal aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
          >
            What changed
          </Item>
        </nav>
        <Workflows />
        <nav aria-labelledby="queues-title">
          <Heading
            id="queues"
            open={!shut.includes("queues")}
            summary={
              urgent > 0 && (
                <span className="font-medium text-crimson">
                  {urgent} {urgent === 1 ? "emergency" : "emergencies"}
                </span>
              )
            }
          >
            Queues
          </Heading>
          <Unfold id="queues-list" open={!shut.includes("queues")}>
            {shownQueues.map((q) => {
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
                  // The list says how urgent the rest are.
                  tone={count && q === "emergency" ? tone : "slate"}
                  icon={<Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                >
                  {label}
                </Item>
              );
            })}
            {idle > 0 && (
              <More open={allQueues} onClick={() => setAllQueues(!allQueues)}>
                {allQueues ? "Hide empty queues" : `${idle} empty ${idle === 1 ? "queue" : "queues"}`}
              </More>
            )}
          </Unfold>
        </nav>
        <nav aria-labelledby="repos-title">
          <Heading id="repos" open={!shut.includes("repos")} summary={filters.repo && <RepoName repo={filters.repo} />}>
            <span className="shrink-0">
              {repos.length} {repos.length === 1 ? "repo" : "repos"}
            </span>
          </Heading>
          <Unfold id="repos-list" open={!shut.includes("repos")}>
            {all && repos.length > REPOS_SHOWN && (
              <div className="relative mx-0.5 mb-1.5">
                <Search aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
                <input
                  type="search"
                  aria-label="Filter repos"
                  placeholder="Filter repos…"
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="h-9 w-full rounded-md border border-transparent bg-muted/60 pr-2 pl-8.5 text-sm pointer-coarse:text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
                />
              </div>
            )}
            <Item
              href={filterHref({ ...filters, repo: undefined })}
              active={!filters.repo && !home && !page && !empty}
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
                  <RepoName repo={repo} />
                </Item>
              );
            })}
            <p role="status" className={cn("text-xs text-muted-foreground", searching && !shown.length ? "px-2.5 py-1.5" : "sr-only")}>
              {searching && (shown.length ? `${shown.length} matching` : "No repos match")}
            </p>
            {!searching && repos.length > REPOS_SHOWN && (
              <More open={all} onClick={() => setAll(!all)}>
                {all ? "Show fewer" : `Show all ${repos.length}`}
              </More>
            )}
          </Unfold>
        </nav>
      </div>
      <div className="flex flex-col items-start gap-0.5 border-t px-4.5 py-2.5 text-xs text-muted-foreground">
        <NotificationsToggle />
      </div>
    </>
  );
}

/** Before "Show all". */
const RUNS_SHOWN = 5;

/** What's under way, then what failed in the last hour and hasn't run again. Gone when there's neither: the header's button is always there. */
function Workflows() {
  const [all, setAll] = useState(false);
  const { active, failed, now } = useShownRuns();
  const runs = [...active, ...failed];
  if (!runs.length) return null;
  return (
    <nav aria-label="Workflows">
      <RunSection id="rail" title="Workflows" runs={runs}>
        <RunRows runs={runs.slice(0, all ? undefined : RUNS_SHOWN)} now={now} narrow />
        {runs.length > RUNS_SHOWN && (
          <More open={all} onClick={() => setAll(!all)}>
            {all ? "Show fewer" : `Show all ${runs.length}`}
          </More>
        )}
      </RunSection>
    </nav>
  );
}

/** Folds the list under it, `<id>-list`. */
const Heading = ({ id, open, summary, children }: { id: "queues" | "repos"; open: boolean; summary?: ReactNode; children: ReactNode }) => (
  <h2 id={`${id}-title`} className="pb-1">
    <FoldButton
      open={open}
      controls={`${id}-list`}
      onClick={() => setOpen(id, !open)}
      summary={summary}
      className="h-8 px-2.5 text-[15px] font-semibold"
    >
      {children}
    </FoldButton>
  </h2>
);

/** Unfolds the rest of a list. */
const More = ({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    aria-expanded={open}
    onClick={onClick}
    className="mt-0.5 h-8 cursor-pointer rounded-md px-2.5 text-[13px] text-muted-foreground hover:text-foreground"
  >
    {children}
  </button>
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
        "relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[15px] text-fg-body hover:bg-muted/60 [a+&]:mt-1",
        active && "bg-muted text-foreground hover:bg-muted",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined && (
        <span
          className={cn(
            "min-w-4 text-right text-sm tabular-nums",
            count ? (tone === "slate" ? "text-muted-foreground" : "font-semibold text-tone") : "text-muted-foreground",
          )}
        >
          {unchecked && count === 0 ? (
            <span title="Not checked yet">
              <span aria-hidden>–</span>
              <span className="sr-only">not checked yet</span>
            </span>
          ) : (
            count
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
