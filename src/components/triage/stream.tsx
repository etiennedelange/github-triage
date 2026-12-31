import { ChevronRight, ExternalLink, X } from "lucide-react";
import { useId, type ReactNode } from "react";

import { AppLink, filterHref, setFilters } from "@/client/url";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { repoLabel } from "@/lib/search";
import { updateCandidates } from "@/lib/updates";
import { cn } from "@/lib/utils";
import { QUEUES, type Facets, type Filters, type Group, type QueueId, type Section } from "@/lib/workbench";

import { botsOpen, useWorkbench } from "./context";
import { openDialog } from "./dialogs-store";
import { FoldButton, setOpen, Unfold } from "./fold";
import { FilterMenu, PRIORITY } from "./filter-menus";
import { NewsBelow } from "./redline";
import { Row } from "./row";

export function Stream({
  filters,
  facets,
  groups,
  bots,
  shut,
  leaving,
  complete,
  notices,
  notes,
  more,
}: {
  filters: Filters;
  facets: Facets;
  groups: Group[];
  /** The bot group is open. */
  bots: boolean;
  /** Groups you folded. */
  shut: ReadonlySet<QueueId>;
  /** Rows that are folding away: on screen, but no longer counted. */
  leaving: ReadonlySet<string>;
  /** False while something may be missing: no all-clear then. */
  complete: boolean;
  /** What you need to know to trust the list. */
  notices: ReactNode;
  /** What a queue covers, once it's the only one shown. */
  notes?: ReactNode;
  /** GitHub holds more than was fetched. */
  more: ReactNode;
}) {
  return (
    <>
      <StreamHeader filters={filters} count={facets.visible.length} />
      <div className="pb-10">
        <div className="empty:hidden">{notices}</div>
        {groups.map((g) => (
          <GroupCard key={g.queue} group={g} only={g.queue === filters.queue} bots={bots} open={!shut.has(g.queue)} leaving={leaving} />
        ))}
        {groups.length === 0 && <Empty filters={filters} complete={complete} held={facets.held} />}
        {facets.held > 0 && groups.length > 0 && <Held filters={filters} held={facets.held} />}
        <div className="space-y-1 py-4 pr-5 pl-6 text-sm text-muted-foreground empty:hidden">
          {notes}
          {more}
        </div>
      </div>
      <NewsBelow rows={groups.flatMap((g) => (shut.has(g.queue) ? [] : g.sections.flatMap((s) => (s.fold && !bots ? [] : s.items))))} />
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
          <span className="truncate">{queue ? QUEUES[queue].label : "Inbox"}</span>
          <span className="text-lg font-normal tracking-normal text-muted-foreground" aria-live="polite">
            {count}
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
function GroupCard({
  group: { queue, sections },
  only,
  bots,
  open,
  leaving,
}: {
  group: Group;
  only: boolean;
  bots: boolean;
  open: boolean;
  leaving: ReadonlySet<string>;
}) {
  const { title, tone } = QUEUES[queue];
  const count = sections.reduce((n, s) => n + s.items.filter((i) => !leaving.has(i.id)).length, 0);
  return (
    <section id={queue} data-tone={tone} aria-labelledby={`${queue}-title`} className="pt-4 [div:empty+&]:pt-0">
      <div aria-hidden className="mx-6 mb-2 border-t [div:empty+section>&]:hidden" />
      <h2 id={`${queue}-title`} className={only ? "sr-only" : "mx-2 text-[15px] font-semibold"}>
        {only ? (
          `${title} ${count}`
        ) : (
          <FoldButton
            open={open}
            controls={`${queue}-rows`}
            onClick={() => setOpen(`group ${queue}`, !open)}
            className="h-9 gap-2 px-4 focus-visible:-outline-offset-2"
          >
            <span className="truncate">{title}</span>
            <span className="text-tone">{count}</span>
          </FoldButton>
        )}
      </h2>
      <Unfold open={open} id={`${queue}-rows`}>
        {sections.map((s) => (
          <SectionRows key={s.id} section={s} leaving={leaving} open={!s.fold || bots} foldable={!!s.fold && sections.length > 1} />
        ))}
      </Unfold>
    </section>
  );
}

function SectionRows({
  section: { label, items },
  leaving,
  open,
  foldable,
}: {
  section: Section;
  leaving: ReadonlySet<string>;
  open: boolean;
  foldable: boolean;
}) {
  const count = items.filter((i) => !leaving.has(i.id)).length;
  const failing = items.filter((i) => i.kind === "pr" && i.pr.checks === "failing").length;
  const rowsId = useId();
  const updates = updateCandidates(items.filter((i) => !leaving.has(i.id)));
  const heading = "flex h-8 w-full items-center gap-2 pr-4 pl-6 text-[13px] text-muted-foreground";
  return (
    <>
      {label &&
        (foldable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? rowsId : undefined}
            onClick={() => botsOpen.set(!open)}
            className={cn(
              heading,
              "mx-2 my-1 w-[calc(100%-1rem)] cursor-pointer rounded-md pl-4 text-left hover:bg-muted/60 focus-visible:-outline-offset-2",
            )}
          >
            <ChevronRight
              aria-hidden
              className={cn("size-3.5 transition-transform duration-180 motion-reduce:transition-none", open && "rotate-90")}
            />
            {label}
            <span className="font-normal text-muted-foreground">{count}</span>
            {failing > 0 && <span className="font-normal text-crimson">{failing} with failing checks</span>}
            <span className="ml-auto font-normal text-muted-foreground">{open ? "Hide" : "Show"}</span>
          </button>
        ) : (
          <h3 className={heading}>
            {label}
            <span className="font-normal text-muted-foreground">{count}</span>
          </h3>
        ))}
      {updates.length > 0 && (
        <div className="pt-1 pr-4 pb-2 pl-6">
          <Button variant="outline" size="sm" onClick={() => openDialog({ type: "updates", items: updates })}>
            Safe updates
          </Button>
        </div>
      )}
      <Unfold open={open} id={rowsId}>
        <ul className="mx-2 space-y-1">
          {items.map((i) => (
            <Row key={i.id} item={i} />
          ))}
        </ul>
      </Unfold>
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
