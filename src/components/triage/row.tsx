import { Bot, ChartPie, Cloud, MessageSquare, Package, ShieldCheck, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { unmark } from "@/client/marks";
import { Button } from "@/components/ui/button";
import { botKind, type BotKind } from "@/lib/bots";
import { relativeAge, type Issue, type PullRequest } from "@/lib/triage";
import { cn } from "@/lib/utils";
import { QUEUES, type WorkItem } from "@/lib/workbench";

import { Age, BRANCH_STATE, Chip, CiChip, DiffStat, iconOf, PrStateChip, SeverityChip, SOURCE, RepoName } from "./chips";
import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { useWorkbench } from "./context";
import { ActionButton, itemActions } from "./item-actions";

export const rowId = (id: string) => `row ${id}`;

/**
 * One item. The line on its left is its urgency; its number sits in the gutter,
 * like a line number in a diff. The one open in the inspector is washed in blue.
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
        "group/row relative flex cursor-pointer items-center gap-x-3 border-t py-2.5 pr-3 pl-1.5 hover:bg-muted/50 sm:pr-4",
        // The whole row is what you are on, so the ring goes round it.
        "has-[[data-row-link]:focus-visible]:outline-2 has-[[data-row-link]:focus-visible]:-outline-offset-2 has-[[data-row-link]:focus-visible]:outline-ring",
        active && "bg-blue/15 hover:bg-blue/15",
      )}
    >
      <span aria-hidden className="absolute inset-y-2.5 left-1.5 w-[3px] rounded-full bg-tone" />
      <span className="flex w-10 shrink-0 justify-end self-start font-mono text-[13px] leading-5 text-muted-foreground sm:w-13">
        <span className="sr-only">{label}</span>
        {number ?? <Icon aria-hidden className="mt-0.5 size-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <a
          href={item.url}
          data-row-link
          aria-current={active ? "true" : undefined}
          title={item.title}
          className="flex min-w-0 text-[15px] leading-5 font-medium outline-none!"
        >
          <span className={cn("truncate max-sm:line-clamp-2 max-sm:whitespace-normal", item.kind === "branch" && "font-mono text-[13px]")}>
            {item.title}
          </span>
        </a>
        {/* One line: what doesn't fit wraps out of sight whole, rather than being cut mid-word. */}
        <div className="mt-0.5 flex h-5 min-w-0 flex-wrap items-center gap-x-3 overflow-clip text-[13px] leading-5 whitespace-nowrap text-muted-foreground *:h-5 *:max-w-full">
          <Meta item={item} />
        </div>
        <div className="mt-1 flex flex-wrap gap-x-3 empty:hidden @xl:hidden">
          <Chips item={item} />
        </div>
      </div>
      {item.kind === "pr" && (
        <span className="hidden @3xl:block">
          <DiffStat pr={item.pr} bar />
        </span>
      )}
      <div className="hidden shrink-0 items-center gap-3 @xl:flex">
        <Chips item={item} />
      </div>
      <div className="hidden shrink-0 items-center gap-1 @lg:flex">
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
              quiet={i > 0}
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

const Author = ({ login }: { login: string }) => (
  <span title={login} className="max-w-1/4! truncate">
    {login}
  </span>
);

/** Its links may be wrapped out of sight, so Tab skips them: the inspector has them too. */
function Meta({ item }: { item: WorkItem }): ReactNode {
  // Long names are shortened, so the age always has room.
  const alone = (item.kind === "pr" && item.mine) || item.kind === "event";
  const repo = item.repo && <RepoName repo={item.repo} className={cn("text-xs leading-5", alone ? "max-w-3/5!" : "max-w-9/20!")} />;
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
              <Author login={it.author} />
            </>
          )}
          <Age iso={it.updatedAt} stale={item.kind === "pr"} />
          {item.kind === "pr" && (
            <span className="contents @3xl:hidden">
              <DiffStat pr={item.pr} />
            </span>
          )}
          {it.comments > 0 && (
            <>
              <Comments item={it} tabIndex={-1} />
            </>
          )}

          {it.labels.slice(0, 2).map((l) => (
            <span key={l.name} title={l.name} className="inline-flex items-center gap-1">
              <span
                aria-hidden
                className="size-1.5 shrink-0 rounded-full ring-1 ring-foreground/20"
                style={{ backgroundColor: `#${l.color}` }}
              />
              <span className="truncate">{l.name}</span>
            </span>
          ))}
          {claude && <ClaudeStatusPill status={claude} tabIndex={-1} />}
        </>
      );
    }
    case "alert":
      return (
        <>
          {repo}
          <span>{SOURCE[item.alert.source].label}</span>
          <Age iso={item.alert.createdAt} verb="Found" />
          {item.alert.detail && (
            <>
              {/* "tool · path" from code scanning. */}
              {item.alert.detail.split(" · ").map((part) => (
                <span key={part} title={part} className="truncate font-mono text-xs leading-5">
                  {part}
                </span>
              ))}
            </>
          )}
        </>
      );
    case "branch":
      return (
        <>
          {repo}
          <Author login={item.branch.author} />
          <Age iso={item.branch.committedAt} verb="Last commit" />
          {item.branch.pr && (
            <>
              <a
                href={item.branch.pr.url}
                tabIndex={-1}
                target="_blank"
                rel="noreferrer"
                className="rounded-sm hover:text-foreground hover:underline focus-visible:-outline-offset-2"
              >
                {item.branch.reason === "merged" ? "Merged in" : "Closed with"}{" "}
                <span className="font-mono text-xs">#{item.branch.pr.number}</span>
              </a>
            </>
          )}
        </>
      );
    case "event":
      return (
        <>
          {repo}

          {(item.event.kind === "watch" || (item.event.kind === "follow" && !item.event.exact)) && <span>first seen</span>}
          <Age iso={item.event.at} verb="Seen" />
        </>
      );
  }
}

/** Generic icons for what a bot does, not its maker's logo. */
const BOT_ICON: Record<BotKind, LucideIcon> = {
  ai: Sparkles,
  security: ShieldCheck,
  dependencies: Package,
  deploy: Cloud,
  coverage: ChartPie,
  ci: Workflow,
  other: Bot,
};

/** The comment count, linking to the newest: a bot's deploy preview or your @claude shows up here. */
export function Comments({ item, tabIndex }: { item: PullRequest | Issue; tabIndex?: -1 }) {
  const last = item.latestComment;
  const words = `${item.comments} ${item.comments === 1 ? "comment" : "comments"}`;
  const count = (
    <>
      <MessageSquare aria-hidden className="size-3" />
      {item.comments}
    </>
  );
  if (!last)
    return (
      <span className="inline-flex items-center gap-1" title={words}>
        {count}
      </span>
    );
  const BotIcon = BOT_ICON[botKind(last.author)];
  return (
    <a
      href={last.url}
      tabIndex={tabIndex}
      target="_blank"
      rel="noreferrer"
      title={`${last.author}, ${relativeAge(last.at)} ago: ${last.excerpt}`}
      aria-label={`${words}, latest by ${last.author} ${relativeAge(last.at)} ago`}
      className="inline-flex items-center gap-1 rounded-sm hover:text-foreground hover:underline focus-visible:-outline-offset-2"
    >
      {count}
      {last.bot && <BotIcon aria-hidden className="size-3" />}
      <span className="max-w-32 truncate">{last.author.replace(/\[bot\]$/, "")}</span>
    </a>
  );
}
