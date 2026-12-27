import { Check, ChevronRight, ExternalLink, X } from "lucide-react";
import type { ReactNode } from "react";

import { AppLink, filterHref, setFilters } from "@/client/url";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { repoLabel } from "@/lib/search";
import { cn } from "@/lib/utils";
import { QUEUES, type Facets, type Filters, type Group, type QueueId, type Section } from "@/lib/workbench";

import { QUEUE_ICON } from "./chips";
import { botsOpen, useWorkbench } from "./context";
import { PriorityMenu, RepoMenu } from "./filter-menus";
import { FxNumber, FxText } from "./refresh-fx";
import { Row } from "./row";

/** For a row's `key` and glow. */
export type RowNews = {
  /**
   * Changes with each live update, and again when you come back to a tab that got the update
   * while hidden, so the row's flash replays where you can see it.
   */
  key: (url: string) => string;
  isNew: (url: string) => boolean;
};

export function Stream({
  filters,
  facets,
  groups,
  repos,
  bots,
  complete,
  notices,
  notes,
  more,
  news,
}: {
  filters: Filters;
  facets: Facets;
  groups: Group[];
  repos: string[];
  /** The bot group is open. */
  bots: boolean;
  /** False while something may be missing: no all-clear then. */
  complete: boolean;
  /** What you need to know to trust the list. */
  notices: ReactNode;
  /** What a queue covers, once it's the only one shown. */
  notes?: ReactNode;
  /** GitHub holds more than was fetched. */
  more: ReactNode;
  news: RowNews;
}) {
  return (
    <>
      <StreamHeader filters={filters} count={facets.visible.length} repos={repos} facets={facets} />
      <div className="pb-10">
        <div className="empty:hidden *:border-t">{notices}</div>
        {groups.map((g) => (
          <GroupCard key={g.queue} group={g} only={g.queue === filters.queue} bots={bots} news={news} />
        ))}
        {groups.length === 0 && <Empty filters={filters} complete={complete} held={facets.held} />}
        {facets.held > 0 && groups.length > 0 && <Held filters={filters} held={facets.held} />}
        <div className="space-y-1 border-t px-4 py-4 text-sm text-muted-foreground empty:hidden sm:pl-18.5">
          {notes}
          {more}
        </div>
      </div>
    </>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-sm whitespace-nowrap",
        on ? "border-line-strong bg-muted" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {on && <Check aria-hidden className="size-3" />}
      {children}
    </button>
  );
}

function StreamHeader({ filters, count, repos, facets }: { filters: Filters; count: number; repos: string[]; facets: Facets }) {
  const { viewer } = useWorkbench();
  const { repo, queue, priority, q, all, hideBots } = filters;
  const chips: [label: ReactNode, off: Partial<Filters>, name: string][] = [];
  if (q) chips.push([`“${q}”`, { q: undefined }, "search"]);
  if (repo) chips.push([repoLabel(repo, viewer), { repo: undefined }, "repo filter"]);
  if (priority)
    chips.push([
      priority === "critical" ? "Critical" : `${priority[0].toUpperCase()}${priority.slice(1)} and up`,
      { priority: undefined },
      "priority filter",
    ]);
  return (
    <div className="sticky top-0 z-10 flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 bg-background/95 px-3 py-3.5 backdrop-blur-sm sm:px-5">
      <h1 className="mr-1 flex items-baseline gap-2.5 text-2xl font-semibold tracking-[-0.015em]">
        <FxText text={queue ? QUEUES[queue].label : "Triage inbox"} />
        <span className="text-sm font-normal tracking-normal whitespace-nowrap text-muted-foreground" aria-live="polite">
          <FxNumber value={count} /> {!queue && !all ? "actionable " : ""}
          {count === 1 ? "item" : "items"}
        </span>
      </h1>
      <div className="flex flex-wrap items-center gap-1.5">
        {/* A queue you picked always shows all of itself. */}
        {!queue && (
          <Toggle on={!all} onClick={() => setFilters({ all: !all })}>
            Action required
          </Toggle>
        )}
        <Toggle on={!!hideBots} onClick={() => setFilters({ hideBots: !hideBots })}>
          Hide bots
        </Toggle>
        {chips.map(([label, off, name]) => (
          <button
            key={name}
            type="button"
            onClick={() => setFilters(off)}
            aria-label={`Clear the ${name}`}
            className="inline-flex h-7.5 max-w-60 cursor-pointer items-center gap-1 rounded-md bg-muted px-2.5 text-sm hover:bg-border"
          >
            <span className="truncate">{label}</span>
            <X aria-hidden className="size-3 shrink-0" />
          </button>
        ))}
      </div>
      {/* Where the header has no room for them. */}
      <div className="flex items-center gap-1.5 lg:hidden">
        <RepoMenu repos={repos} filters={filters} facets={facets} />
        <PriorityMenu filters={filters} />
      </div>
    </div>
  );
}

/** `only`: the page is this queue, so the page's title has said it. */
function GroupCard({ group: { queue, count, sections }, only, bots, news }: { group: Group; only: boolean; bots: boolean; news: RowNews }) {
  const { title, tone } = QUEUES[queue];
  const Icon = QUEUE_ICON[queue];
  return (
    <section
      id={queue}
      data-fx-panel
      data-tone={tone}
      aria-labelledby={`${queue}-title`}
      className={cn("@container", !only && "pt-9 [div:empty+&]:pt-2")}
    >
      <h2
        id={`${queue}-title`}
        className={cn("flex h-12 items-center gap-4 pr-4 pl-1.5 text-lg font-semibold text-tone", only && "sr-only")}
      >
        <span className="flex w-10 shrink-0 justify-end sm:w-13">
          <Icon aria-hidden className="size-4.5" />
        </span>
        <FxText text={title} />
        <span className="font-normal">
          <FxNumber value={count} />
        </span>
      </h2>
      {sections.map((s) => (
        <SectionRows key={s.id} section={s} open={!s.fold || bots} foldable={!!s.fold && sections.length > 1} news={news} />
      ))}
    </section>
  );
}

function SectionRows({
  section: { label, hint, items },
  open,
  foldable,
  news,
}: {
  section: Section;
  open: boolean;
  foldable: boolean;
  news: RowNews;
}) {
  const failing = items.filter((i) => i.kind === "pr" && i.pr.checks === "failing").length;
  const heading = "flex h-11 w-full items-center gap-2 border-t pr-4 pl-15.5 text-sm font-medium sm:pl-18.5";
  return (
    <>
      {label &&
        (foldable ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => botsOpen.set(!open)}
            className={cn(heading, "cursor-pointer text-left hover:bg-muted focus-visible:-outline-offset-2")}
          >
            <ChevronRight aria-hidden className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-90")} />
            {label}
            <span className="font-normal text-muted-foreground">{items.length}</span>
            {failing > 0 && <span className="font-normal text-crimson">{failing} with failing checks</span>}
            <span className="ml-auto font-normal text-muted-foreground">{open ? "Hide" : "Show"}</span>
          </button>
        ) : (
          <h3 className={heading}>
            {label}
            <span className="font-normal text-muted-foreground">{items.length}</span>
            {hint && <span className="truncate font-normal text-muted-foreground max-sm:hidden">{hint}</span>}
          </h3>
        ))}
      {open && (
        <ul>
          {items.map((i) => (
            <Row key={news.key(i.id)} item={i} live={news.isNew(i.id)} />
          ))}
        </ul>
      )}
    </>
  );
}

const Held = ({ filters, held }: { filters: Filters; held: number }) => (
  <p className="border-t py-5 pr-4 pl-15.5 text-sm text-muted-foreground sm:pl-18.5">
    {held} more {held === 1 ? "item" : "items"} can wait: assigned issues, lower alerts, and pull requests with nothing for you to do yet.{" "}
    <AppLink href={filterHref({ ...filters, all: true })} className="font-medium text-blue underline-offset-4 hover:underline">
      Show everything
    </AppLink>
  </p>
);

function Empty({ filters, complete, held }: { filters: Filters; complete: boolean; held: number }) {
  const { queue, repo, priority, q, hideBots } = filters;
  const narrowed = repo || priority || q || hideBots;
  return (
    <div className="mx-auto max-w-md space-y-2 py-16 text-center">
      <h2 className="text-base font-semibold">
        {narrowed ? "Nothing matches these filters" : queue ? QUEUES[queue].empty : complete ? "Inbox zero" : "Nothing so far"}
      </h2>
      <p className="text-sm text-muted-foreground">
        {!complete
          ? "Some of GitHub hasn't been checked yet, so this may not be everything."
          : narrowed
            ? "Clear them to see the rest."
            : queue
              ? "New ones show up here as they happen."
              : "Nothing needs you right now."}
      </p>
      <div className="flex justify-center gap-2 pt-1">
        {narrowed && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setFilters({ repo: undefined, priority: undefined, q: undefined, hideBots: false })}
          >
            Clear filters
          </Button>
        )}
        {held > 0 && (
          <Button variant="outline" size="sm" onClick={() => setFilters({ all: true })}>
            Show {held} that can wait
          </Button>
        )}
      </div>
    </div>
  );
}

/** Open items on a repo that no list here holds (Dependabot's older PRs, mostly), with where to see them. */
export function OnGitHub({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground"
      >
        {children}
        <ExternalLink aria-hidden className="size-3" />
      </a>
    </p>
  );
}

export function StreamSkeleton() {
  const groups: [QueueId, number][] = [
    ["emergency", 2],
    ["review", 2],
    ["action", 3],
    ["intake", 3],
  ];
  return (
    <div aria-busy aria-label="Loading your inbox">
      <Skeleton className="m-4 h-7 w-72 max-w-[80%]" />
      {groups.map(([queue, rows]) => (
        <div key={queue} className="pt-4">
          <Skeleton className="mb-2.5 ml-4 h-5 w-48" />
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex h-20 items-center gap-4 border-t px-4">
              <Skeleton className="size-4 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="h-2.5 w-2/5" />
              </div>
              <Skeleton className="hidden h-6 w-20 sm:block" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
