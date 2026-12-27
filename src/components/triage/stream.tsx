import { ChevronRight, ExternalLink, X } from "lucide-react";
import type { ReactNode } from "react";

import { AppLink, filterHref, setFilters } from "@/client/url";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { repoLabel } from "@/lib/search";
import { cn } from "@/lib/utils";
import { QUEUES, type Facets, type Filters, type Group, type QueueId, type Section } from "@/lib/workbench";

import { botsOpen, useWorkbench } from "./context";
import { FilterMenu, PRIORITY } from "./filter-menus";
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
      <StreamHeader filters={filters} count={facets.visible.length} />
      <div className="pb-10">
        <div className="empty:hidden">{notices}</div>
        {groups.map((g) => (
          <GroupCard key={g.queue} group={g} only={g.queue === filters.queue} bots={bots} news={news} />
        ))}
        {groups.length === 0 && <Empty filters={filters} complete={complete} held={facets.held} />}
        {facets.held > 0 && groups.length > 0 && <Held filters={filters} held={facets.held} />}
        <div className="space-y-1 py-4 pr-5 pl-6 text-sm text-muted-foreground empty:hidden">
          {notes}
          {more}
        </div>
      </div>
    </>
  );
}

function StreamHeader({ filters, count }: { filters: Filters; count: number }) {
  const { viewer } = useWorkbench();
  const { repo, queue, priority, q, all, hideBots } = filters;
  const chips: [label: string, off: Partial<Filters>, name: string][] = [];
  if (q) chips.push([`“${q}”`, { q: undefined }, "search"]);
  if (repo) chips.push([repoLabel(repo, viewer), { repo: undefined }, "repo filter"]);
  if (priority) chips.push([PRIORITY[priority], { priority: undefined }, "priority filter"]);
  if (hideBots) chips.push(["No bots", { hideBots: false }, "bot filter"]);
  if (all && !queue) chips.push(["Including what can wait", { all: false }, "wider view"]);
  return (
    <div className="sticky top-0 z-10 space-y-3 bg-background/95 pt-4 pr-4 pb-2 pl-6 backdrop-blur-sm">
      <div className="flex items-center gap-2">
        <h1 className="flex min-w-0 flex-1 items-baseline gap-2.5 text-xl font-semibold @md:text-2xl tracking-[-0.015em]">
          <span className="truncate">
            <FxText text={queue ? QUEUES[queue].label : "Inbox"} />
          </span>
          <span className="text-lg font-normal tracking-normal text-muted-foreground" aria-live="polite">
            <FxNumber value={count} />
            <span className="sr-only"> {count === 1 ? "item" : "items"}</span>
          </span>
        </h1>
        <FilterMenu filters={filters} />
      </div>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {chips.map(([label, off, name]) => (
            <button
              key={name}
              type="button"
              onClick={() => setFilters(off)}
              aria-label={`Clear the ${name}`}
              className="inline-flex h-7.5 max-w-full cursor-pointer items-center gap-1.5 rounded-md bg-muted px-2.5 text-sm hover:bg-border"
            >
              <span className="truncate">{label}</span>
              <X aria-hidden className="size-3 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** `only`: the page is this queue, so the page's title has said it. */
function GroupCard({ group: { queue, count, sections }, only, bots, news }: { group: Group; only: boolean; bots: boolean; news: RowNews }) {
  const { title, tone } = QUEUES[queue];
  return (
    <section id={queue} data-fx-panel data-tone={tone} aria-labelledby={`${queue}-title`} className="pt-4 [div:empty+&]:pt-0">
      <div aria-hidden className="mx-6 mb-2 border-t [div:empty+section>&]:hidden" />
      <h2 id={`${queue}-title`} className={cn("flex h-9 items-center gap-2 pr-4 pl-6 text-[15px] font-semibold", only && "sr-only")}>
        <FxText text={title} />
        <span className="text-tone">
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
  section: { label, items },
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
  const heading = "flex h-8 w-full items-center gap-2 pr-4 pl-6 text-[13px] text-muted-foreground";
  return (
    <>
      {label &&
        (foldable ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => botsOpen.set(!open)}
            className={cn(
              heading,
              "mx-2 my-1 w-[calc(100%-1rem)] cursor-pointer rounded-md pl-4 text-left hover:bg-muted/60 focus-visible:-outline-offset-2",
            )}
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
          </h3>
        ))}
      {open && (
        <ul className="mx-2 space-y-1">
          {items.map((i) => (
            <Row key={news.key(i.id)} item={i} live={news.isNew(i.id)} />
          ))}
        </ul>
      )}
    </>
  );
}

const Held = ({ filters, held }: { filters: Filters; held: number }) => (
  <p className="pt-6 pr-5 pl-6 text-sm text-muted-foreground">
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
      <Skeleton className="mt-6 mb-4 ml-6 h-7 w-40" />
      {groups.map(([queue, rows]) => (
        <div key={queue} className="pt-6 pr-6 pl-6">
          <Skeleton className="mb-3 h-4 w-36" />
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="space-y-2.5 py-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
