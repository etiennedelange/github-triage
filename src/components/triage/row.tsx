import { Bot, ChartPie, Cloud, MessageSquare, Package, ShieldCheck, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";

import { useNews } from "@/client/news";
import { botKind, type BotKind } from "@/lib/bots";
import { relativeAge, type Issue, type PullRequest } from "@/lib/triage";
import { cn } from "@/lib/utils";
import { QUEUES, type WorkItem } from "@/lib/workbench";

import { Age, BRANCH_STATE, Chip, CiChip, DiffStat, iconOf, PrStateChip, SeverityChip, SOURCE, RepoName } from "./chips";
import { ClaudeProgress, ClaudeStatusPill } from "./claude";
import { useWorkbench } from "./context";
import { checksWere, Edit, Mark, playing, stateWas, useEdits } from "./redline";

export const rowId = (id: string) => `row ${id}`;

/**
 * One item: what it is, then its state if that needs you, where and when. Every row is set alike:
 * its group says how urgent it is, and the page it opens has the rest.
 */
export function Row({ item }: { item: WorkItem }) {
  const workbench = useWorkbench();
  const news = useNews().get(item.id);
  const gone = news?.kind === "cleared";
  const active = workbench.active?.id === item.id;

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
      {...playing(news)}
      inert={gone}
      aria-hidden={gone || undefined}
      data-tone={item.tone}
      onClick={onClick}
      className={cn(
        "relative cursor-pointer rounded-md py-1 pr-4 pl-4 transition-colors hover:bg-muted/60 motion-reduce:transition-none",
        // The whole row is what you are on, so the ring goes round it.
        "has-[[data-row-link]:focus-visible]:outline-2 has-[[data-row-link]:focus-visible]:-outline-offset-2 has-[[data-row-link]:focus-visible]:outline-ring",
        active && "bg-pink-wash hover:bg-pink-wash",
      )}
    >
      {news && <Mark kind={news.kind} className="absolute top-1 left-1" />}
      <a
        href={item.url}
        data-row-link
        aria-current={active ? "true" : undefined}
        title={item.title}
        className={cn("block truncate text-[15px] leading-6 outline-none!", item.kind === "branch" && "font-mono text-sm leading-6")}
      >
        <span className="sr-only">{iconOf(item).label}: </span>
        {item.title}
      </a>
      {/* One line: what doesn't fit wraps out of sight whole, rather than being cut mid-word. */}
      <div className="flex h-5 min-w-0 flex-wrap items-center gap-x-3 overflow-clip text-[13px] leading-5 whitespace-nowrap text-muted-foreground *:h-5 *:max-w-full">
        <Chips item={item} />
        <Meta item={item} />
      </div>
    </li>
  );
}

/** Its state: one chip for the checks, one for the rest, never mixed. */
function Chips({ item }: { item: WorkItem }) {
  const { news, was, state, checks } = useEdits(item);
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
        {state ? (
          <Edit news={news} was={stateWas(was)}>
            <PrStateChip pr={item.pr} mine={item.mine} quiet />
          </Edit>
        ) : (
          (item.home !== "review" || item.pr.conflicting || item.pr.isDraft) && <PrStateUnlessChecks item={item} />
        )}
        {/* Passing is the normal case: the inspector says so. That it changed to it is news. */}
        {checks ? (
          <Edit news={news} was={checksWere(was)} brief={item.pr.checks === "passing"}>
            <CiChip state={item.pr.checks} />
          </Edit>
        ) : (
          item.pr.checks !== "passing" && <CiChip state={item.pr.checks} />
        )}
      </>
    );
  const chip =
    item.kind === "alert" ? <SeverityChip severity={item.alert.severity} /> : item.kind === "branch" && <BranchState item={item} />;
  return state ? (
    <Edit news={news} was={stateWas(was)}>
      {chip}
    </Edit>
  ) : (
    chip
  );
}

function BranchState({ item: { branch } }: { item: Extract<WorkItem, { kind: "branch" }> }) {
  const { tone, hint, words } = BRANCH_STATE[branch.reason];
  return (
    <Chip tone={tone} title={hint} quiet>
      {words}
    </Chip>
  );
}

/** Failing checks are the whole story on your own PR unless there's a conflict or a change request too. */
function PrStateUnlessChecks({ item: { pr, mine } }: { item: Extract<WorkItem, { kind: "pr" }> }) {
  if (mine && pr.checks === "failing" && !pr.conflicting && pr.review !== "CHANGES_REQUESTED") return null;
  return <PrStateChip pr={pr} mine={mine} quiet />;
}

const Author = ({ login }: { login: string }) => (
  <span title={login} className="max-w-1/4! truncate">
    {login}
  </span>
);

/** Its links may be wrapped out of sight, so Tab skips them: the inspector has them too. */
function Meta({ item }: { item: WorkItem }): ReactNode {
  const { viewer } = useWorkbench();
  // Long names are shortened, so the age always has room.
  const alone = (item.kind === "pr" && item.mine) || item.kind === "event";
  const repo = item.repo && <RepoName repo={item.repo} className={cn(alone ? "max-w-3/5!" : "max-w-1/2!")} />;
  switch (item.kind) {
    case "pr":
    case "issue": {
      const it = item.kind === "pr" ? item.pr : item.issue;
      return (
        <>
          {repo}
          {/* On your own, your name says nothing. */}
          {it.author !== viewer && <Author login={it.author} />}
          <Age iso={it.updatedAt} stale={item.kind === "pr"} />
          {/* How big a review it is. */}
          {item.home === "review" && item.kind === "pr" && <DiffStat pr={item.pr} quiet />}
          {it.comments > 0 && (
            <span className="inline-flex items-center gap-1" title={commentWords(it.comments)}>
              <MessageSquare aria-hidden className="size-3.5" />
              {it.comments}
              <span className="sr-only">{it.comments === 1 ? "comment" : "comments"}</span>
            </span>
          )}
          {item.kind === "pr" ? (
            item.pr.claude && <ClaudeStatusPill status={item.pr.claude} inRow />
          ) : (
            <ClaudeProgress issue={item.issue} inRow />
          )}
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
                <span className="font-mono text-[13px]">#{item.branch.pr.number}</span>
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

const commentWords = (n: number) => `${n} ${n === 1 ? "comment" : "comments"}`;

/** The comment count, linking to the newest: a bot's deploy preview or your @claude shows up here. */
export function Comments({ item }: { item: PullRequest | Issue }) {
  const last = item.latestComment;
  const words = commentWords(item.comments);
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
