import { Bot, MessageSquare } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { unmark } from "@/client/marks";
import { Button } from "@/components/ui/button";
import { relativeAge, type Issue, type PullRequest } from "@/lib/triage";
import { cn } from "@/lib/utils";
import { QUEUES, type WorkItem } from "@/lib/workbench";

import { Age, BRANCH_STATE, Chip, CiChip, DiffStat, iconOf, PrStateChip, SeverityChip, SOURCE } from "./chips";
import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { useWorkbench } from "./context";
import { ActionButton, itemActions } from "./item-actions";

export const rowId = (id: string) => `row ${id}`;

/**
 * One item. The bar on its left is its urgency; the blue outline is the one open in the inspector.
 * Chips and buttons drop out as the list narrows, least needed first: the inspector has them all.
 */
export function Row({ item, live }: { item: WorkItem; live?: boolean }) {
  const workbench = useWorkbench();
  const active = workbench.active?.id === item.id;
  const { icon: Icon, label } = iconOf(item);
  const actions = itemActions(item, workbench).filter((a) => !a.inspectorOnly);
  const number = item.kind === "pr" ? item.pr.number : item.kind === "issue" ? item.issue.number : undefined;

  // The title is the keyboard's way in; a click anywhere else on the row does the same.
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const target = (e.target as HTMLElement).closest("a, button");
    if (target && !target.hasAttribute("data-row-link")) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    workbench.open(item.id);
  };
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <li
      id={rowId(item.id)}
      data-live={live || undefined}
      data-tone={item.tone}
      onClick={onClick}
      className={cn(
        "group/row relative flex cursor-pointer scroll-mt-28 scroll-mb-4 items-center gap-x-3 border-t py-2 pr-3 pl-4 first:border-t-0 hover:bg-muted/50",
        active && "bg-blue/10 ring-1 ring-blue ring-inset hover:bg-blue/10",
      )}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-tone" />
      <Icon aria-label={label} className="size-4 shrink-0 self-start text-tone max-sm:hidden sm:mt-0.5" />
      <div className="min-w-0 flex-1">
        <a
          href={item.url}
          data-row-link
          aria-current={active ? "true" : undefined}
          title={item.title}
          className="flex min-w-0 items-baseline gap-1.5 text-sm leading-5 font-medium focus-visible:outline-offset-1"
        >
          {number !== undefined && <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">#{number}</span>}
          <span className={cn("truncate max-sm:line-clamp-2 max-sm:whitespace-normal", item.kind === "branch" && "font-mono text-[13px]")}>
            {item.title}
          </span>
        </a>
        <div className="mt-0.5 flex min-w-0 items-center gap-x-1.5 overflow-hidden text-xs whitespace-nowrap text-muted-foreground *:shrink-0">
          <Meta item={item} />
        </div>
        <div className="mt-1.5 flex flex-wrap gap-1.5 empty:hidden @xl:hidden">
          <Chips item={item} />
        </div>
      </div>
      {item.kind === "pr" && (
        <span className="hidden @3xl:block">
          <DiffStat pr={item.pr} bar />
        </span>
      )}
      <div className="hidden shrink-0 items-center gap-1.5 @xl:flex">
        <Chips item={item} />
      </div>
      <div className="hidden shrink-0 items-center gap-1.5 @lg:flex">
        {item.kind === "issue" && <ClaudeAction issue={item.issue} />}
        {item.mark ? (
          <Button variant="outline" size="xs" onClick={() => unmark(item.id)} aria-label={`Bring back: ${item.title}`}>
            Bring back
          </Button>
        ) : (
          actions.map((a, i) => (
            <ActionButton
              key={a.id}
              action={a}
              item={item}
              filled={a.tone === "positive" && (item.home === "review" || item.home === "merge")}
              // A pull request's row has the most on it already.
              className={cn(
                i > 0 && (item.kind !== "pr" ? "hidden @2xl:inline-flex" : i === 1 ? "hidden @3xl:inline-flex" : "hidden @5xl:inline-flex"),
              )}
            />
          ))
        )}
      </div>
    </li>
  );
}

/** Its state: one chip for the checks, one for the rest, never mixed. */
function Chips({ item }: { item: WorkItem }) {
  if (item.mark)
    return (
      <Chip tone="slate" title={`From ${QUEUES[item.home].label}`}>
        {item.mark.kind === "triaged"
          ? "Triaged"
          : `Until ${new Date(item.mark.until).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`}
      </Chip>
    );
  if (item.kind === "pr")
    return (
      <>
        {/* In "Needs your review" the state is the heading. */}
        {(item.home !== "review" || item.pr.conflicting || item.pr.isDraft) && <PrStateUnlessChecks item={item} />}
        <CiChip state={item.pr.checks} />
      </>
    );
  if (item.kind === "alert") return <SeverityChip severity={item.alert.severity} />;
  if (item.kind === "branch") {
    const state = BRANCH_STATE[item.branch.reason];
    return (
      <Chip tone={state.tone} title={state.hint}>
        {state.words}
      </Chip>
    );
  }
  return null;
}

/** Failing checks are the whole story on your own PR unless there's a conflict or a change request too. */
function PrStateUnlessChecks({ item: { pr, mine } }: { item: Extract<WorkItem, { kind: "pr" }> }) {
  if (mine && pr.checks === "failing" && !pr.conflicting && pr.review !== "CHANGES_REQUESTED") return null;
  return <PrStateChip pr={pr} mine={mine} />;
}

const Dot = () => <span aria-hidden>·</span>;

function Meta({ item }: { item: WorkItem }): ReactNode {
  const repo = item.repo && <span className="font-mono text-[11px]">{item.repo}</span>;
  switch (item.kind) {
    case "pr":
    case "issue": {
      const it = item.kind === "pr" ? item.pr : item.issue;
      const claude = item.kind === "pr" && item.pr.claude;
      return (
        <>
          {repo}
          {!(item.kind === "pr" && item.mine) && (
            <>
              <Dot />
              <span>{it.author}</span>
            </>
          )}
          <Dot />
          <Age iso={it.updatedAt} stale={item.kind === "pr"} />
          {item.kind === "pr" && (
            <span className="contents @3xl:hidden">
              <Dot />
              <DiffStat pr={item.pr} />
            </span>
          )}
          {it.comments > 0 && (
            <>
              <Dot />
              <Comments item={it} />
            </>
          )}
          {it.labels.length > 0 && <Dot />}
          {it.labels.slice(0, 2).map((l) => (
            <span key={l.name} className="inline-flex items-center gap-1">
              <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: `#${l.color}` }} />
              {l.name}
            </span>
          ))}
          {claude && <ClaudeStatusPill status={claude} />}
        </>
      );
    }
    case "alert":
      return (
        <>
          {repo}
          <Dot />
          <span>{SOURCE[item.alert.source].label}</span>
          <Dot />
          <Age iso={item.alert.createdAt} verb="Found" />
          {item.alert.detail && (
            <>
              <Dot />
              <span className="font-mono text-[11px]">{item.alert.detail}</span>
            </>
          )}
        </>
      );
    case "branch":
      return (
        <>
          {repo}
          <Dot />
          <span>{item.branch.author}</span>
          <Dot />
          <Age iso={item.branch.committedAt} verb="Last commit" />
          {item.branch.pr && (
            <>
              <Dot />
              <a href={item.branch.pr.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
                {item.branch.reason === "merged" ? "Merged in" : "Closed with"}{" "}
                <span className="font-mono text-[11px]">#{item.branch.pr.number}</span>
              </a>
            </>
          )}
        </>
      );
    case "event":
      return (
        <>
          {repo}
          {repo && <Dot />}
          {(item.event.kind === "watch" || (item.event.kind === "follow" && !item.event.exact)) && <span>first seen</span>}
          <Age iso={item.event.at} verb="Seen" />
        </>
      );
  }
}

/** The comment count, linking to the newest: a bot's deploy preview or your @claude shows up here. */
export function Comments({ item }: { item: PullRequest | Issue }) {
  const last = item.latestComment;
  const count = (
    <>
      <MessageSquare aria-hidden className="size-3" />
      {item.comments}
    </>
  );
  if (!last)
    return (
      <span className="inline-flex items-center gap-1" title={`${item.comments} comments`}>
        {count}
      </span>
    );
  return (
    <a
      href={last.url}
      target="_blank"
      rel="noreferrer"
      title={`${last.author}, ${relativeAge(last.at)} ago: ${last.excerpt}`}
      aria-label={`${item.comments} comments, latest by ${last.author} ${relativeAge(last.at)} ago`}
      className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
    >
      {count}
      {last.bot && <Bot aria-hidden className="size-3" />}
      <span className="max-w-32 truncate">{last.author.replace(/\[bot\]$/, "")}</span>
    </a>
  );
}
