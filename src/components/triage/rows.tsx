import {
  Bot,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  Code,
  Eye,
  GitBranch,
  GitPullRequest,
  GitPullRequestDraft,
  KeyRound,
  MessageSquare,
  Package,
  Star,
  UserPlus,
} from "lucide-react";
import { createContext, use, type ReactNode } from "react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { STATS, type LaterItem, type Stat, type Task } from "@/lib/board";
import type { ActivityEvent } from "@/lib/github/activity";
import type { StaleBranch, StaleReason } from "@/lib/github/branches";
import {
  isStale,
  prNextStep,
  relativeAge,
  type AlertSource,
  type ChecksState,
  type Issue,
  type PrNextStep,
  type PullRequest,
  type SecurityAlert,
  type Severity,
} from "@/lib/triage";
import { AppLink, boardHref } from "@/client/url";
import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { cn } from "@/lib/utils";

export const TONE = {
  // Outlined, not tinted: coloured text on a tint of itself fell under 4.5:1 on the elevated panels.
  danger: "border border-destructive/45 text-destructive",
  orange: "border border-orange/55 text-orange-text",
  warning: "border border-warning/55 text-warning-text",
  success: "border border-success/55 text-success-text",
  info: "border border-info/45 text-info",
  muted: "border text-muted-foreground",
} as const;
export type Tone = keyof typeof TONE;

/** The same colours for words that stand on their own. */
export const TEXT: Record<Tone, string> = {
  danger: "text-destructive",
  orange: "text-orange-text",
  warning: "text-warning-text",
  success: "text-success-text",
  info: "text-info",
  muted: "text-muted-foreground",
};

/** The strip on top and the edge of each row under it, in the same colours. */
export const URGENT: Record<Exclude<Tone, "info">, string> = {
  danger: "bg-urgent-danger",
  orange: "bg-urgent-orange",
  warning: "bg-urgent-warning",
  success: "bg-urgent-success",
  muted: "bg-urgent-muted",
};

export function Pill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-medium whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** `live`: arrived or changed via a live update; the row flashes once (see [data-live] in globals.css). */
type LiveProp = { live?: boolean };

/** Whose repos go without their owner's name in rows: yours. Everyone else's say whose they are. */
export const ViewerContext = createContext<string | undefined>(undefined);

/**
 * One line per item, everywhere on the board: what it is, then why it's here, where and how old.
 * Those last three line up down the list. What `meta` holds shows as far as there's room.
 */
function Row({
  icon,
  title,
  url,
  number,
  meta,
  reason,
  repo,
  age,
  quiet,
  edge,
  live,
}: LiveProp & {
  icon: ReactNode;
  title: string;
  url: string;
  number?: number;
  meta?: ReactNode;
  reason?: ReactNode;
  /** Left out where the whole list is about one repo. */
  repo?: string;
  age: ReactNode;
  /** Can wait: a lighter title. */
  quiet?: boolean;
  /** Needs you: why, as in the strip on top. */
  edge?: Stat;
}) {
  return (
    <li
      data-live={live || undefined}
      className="group/row relative -mx-2 flex flex-wrap items-center gap-x-2.5 rounded-md px-2 text-sm hover:bg-card max-sm:py-1.5 sm:min-h-7.5 sm:flex-nowrap"
    >
      {edge && <span aria-hidden className={cn("absolute inset-y-px left-0 w-[3px]", URGENT[STATS[edge].tone])} />}
      <span className="shrink-0">{icon}</span>
      <div className="flex min-w-0 flex-1 items-center gap-x-2.5 max-sm:basis-[calc(100%-2rem)]">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          data-row-link
          title={title}
          className={cn(
            "max-w-full py-1 leading-snug hover:underline focus-visible:outline-offset-0 max-sm:line-clamp-2 max-sm:break-words sm:shrink-0 sm:truncate",
            !quiet && "font-medium",
          )}
        >
          {title}
          {number !== undefined && <span className="ml-1 font-normal text-muted-foreground">#{number}</span>}
        </a>
        {meta && (
          // Wraps into its own hidden second line, so a detail shows whole or not at all.
          <div className="hidden h-6 min-w-0 flex-1 flex-wrap items-center gap-x-2.5 type-narrow overflow-hidden text-xs leading-6 text-muted-foreground sm:flex">
            {/* Nothing wraps off the front of a line, so without this the first detail could be cut in half. */}
            <span aria-hidden className="-mr-2.5 h-6 w-0" />
            {meta}
          </div>
        )}
      </div>
      <div className="type-narrow flex shrink-0 items-center gap-x-2.5 text-xs text-muted-foreground max-sm:pl-6.5">
        {reason}
        {repo && <RepoLink repo={repo} />}
        <span className="shrink-0 whitespace-nowrap tabular-nums sm:w-8 sm:text-right">{age}</span>
      </div>
    </li>
  );
}

/** Why a row is where it is, in words. */
function Reason({ tone, hint, children }: { tone: Tone; hint?: string; children: ReactNode }) {
  return (
    <span title={hint} className={cn("font-medium whitespace-nowrap", TEXT[tone])}>
      {children}
    </span>
  );
}

function RepoLink({ repo }: { repo: string }) {
  const viewer = use(ViewerContext);
  const [owner, name] = repo.split("/");
  return (
    <AppLink
      href={boardHref({ repo })}
      className="truncate py-1 hover:text-foreground hover:underline max-sm:max-w-40 sm:w-32"
      title={`Show only ${repo}`}
    >
      {owner === viewer ? name : repo}
    </AppLink>
  );
}

function Age({ iso, verb = "updated", flagStale = true }: { iso: string; verb?: string; flagStale?: boolean }) {
  const stale = flagStale && isStale(iso);
  return (
    <time
      dateTime={iso}
      title={`${verb} ${new Date(iso).toLocaleString()}${stale ? ", stale" : ""}`}
      className={cn(stale && "text-orange-text")}
    >
      {relativeAge(iso)}
      {stale && <span className="sr-only"> stale</span>}
    </time>
  );
}

function Labels({ labels }: { labels: { name: string; color: string }[] }) {
  return labels.slice(0, 3).map((l) => (
    <span key={l.name} className="inline-flex items-center gap-1">
      <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: `#${l.color}` }} />
      {l.name}
    </span>
  ));
}

function CommonMeta({ item }: { item: PullRequest | Issue }) {
  return (
    <>
      <span>{item.author}</span>
      {item.comments > 0 && <Comments item={item} />}
      <Labels labels={item.labels} />
    </>
  );
}

/** The comment count, and who commented last: a bot's deploy preview or your @claude shows up here. */
function Comments({ item }: { item: PullRequest | Issue }) {
  const last = item.latestComment;
  const count = (
    <>
      <MessageSquare aria-hidden className="size-3" />
      {item.comments}
    </>
  );
  if (!last) {
    return (
      <span className="inline-flex items-center gap-0.5" aria-label={`${item.comments} comments`}>
        {count}
      </span>
    );
  }
  const name = last.author.replace(/\[bot\]$/, "");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <a
          href={last.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`${item.comments} comments, latest by ${last.author} ${relativeAge(last.at)} ago`}
          className="-my-1.5 inline-flex min-w-0 items-center gap-1 py-1.5 hover:text-foreground hover:underline"
        >
          <span className="inline-flex items-center gap-0.5">{count}</span>
          {last.bot && <Bot aria-hidden className="size-3 shrink-0" />}
          <span className="max-w-36 truncate">{name}</span>
        </a>
      </TooltipTrigger>
      <TooltipContent className="max-w-80">
        <span className="font-medium">{last.author}</span>, {relativeAge(last.at)} ago
        {last.excerpt && <span className="mt-0.5 block opacity-80">{last.excerpt}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

function DiffStat({ pr }: { pr: PullRequest }) {
  return (
    <span className="tabular-nums">
      <span className="text-success-text">+{pr.additions}</span> <span className="text-destructive">−{pr.deletions}</span>
    </span>
  );
}

const CHECKS: Record<ChecksState, { icon: typeof CircleCheck; className: string; label: string } | null> = {
  passing: { icon: CircleCheck, className: "text-success", label: "Checks passing" },
  failing: { icon: CircleX, className: "text-destructive", label: "Checks failing" },
  pending: { icon: CircleDashed, className: "text-warning", label: "Checks running" },
  none: null,
};

function Checks({ state }: { state: ChecksState }) {
  const c = CHECKS[state];
  if (!c) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={c.label}>
          <c.icon aria-hidden className={cn("size-4", c.className)} />
        </span>
      </TooltipTrigger>
      <TooltipContent>{c.label}</TooltipContent>
    </Tooltip>
  );
}

const NEXT_STEP: Record<PrNextStep, { label: string; tone: Tone }> = {
  "fix-checks": { label: "Fix checks", tone: "danger" },
  "resolve-conflicts": { label: "Conflicts", tone: "orange" },
  "address-review": { label: "Changes requested", tone: "orange" },
  merge: { label: "Ready to merge", tone: "success" },
  wait: { label: "Awaiting review", tone: "muted" },
  draft: { label: "Draft", tone: "muted" },
};

const REVIEW: Record<NonNullable<PullRequest["review"]>, { label: string; tone: Tone }> = {
  APPROVED: { label: "Approved", tone: "success" },
  CHANGES_REQUESTED: { label: "Changes requested", tone: "orange" },
  REVIEW_REQUIRED: { label: "Needs review", tone: "muted" },
};

type ItemRowProps = LiveProp & { showRepo?: boolean; reason?: ReactNode; quiet?: boolean; edge?: Stat };

/**
 * `perspective` picks what matters when nothing else gives a `reason`: as the author you want
 * your next step; as a reviewer or maintainer, the current review state.
 */
function PrRow({
  pr,
  perspective,
  reason,
  showRepo = true,
  quiet,
  edge,
  live,
}: ItemRowProps & { pr: PullRequest; perspective: "author" | "reviewer" }) {
  const Icon = pr.isDraft ? GitPullRequestDraft : GitPullRequest;
  const review = pr.review && REVIEW[pr.review];
  const state =
    perspective === "author"
      ? NEXT_STEP[prNextStep(pr)]
      : pr.isDraft
        ? NEXT_STEP.draft
        : pr.conflicting
          ? NEXT_STEP["resolve-conflicts"]
          : review;
  return (
    <Row
      icon={
        <Icon
          aria-label={pr.isDraft ? "Draft pull request" : "Pull request"}
          className={cn("size-4", pr.isDraft ? "text-muted-foreground" : "text-success")}
        />
      }
      title={pr.title}
      url={pr.url}
      number={pr.number}
      live={live}
      quiet={quiet}
      edge={edge}
      repo={showRepo ? pr.repo : undefined}
      age={<Age iso={pr.updatedAt} />}
      meta={
        <>
          <CommonMeta item={pr} />
          <DiffStat pr={pr} />
        </>
      }
      reason={
        <>
          {pr.claude && <ClaudeStatusPill status={pr.claude} />}
          <Checks state={pr.checks} />
          {reason ?? (state && <Reason tone={state.tone}>{state.label}</Reason>)}
        </>
      }
    />
  );
}

function IssueRow({ issue, reason, showRepo = true, quiet, edge, live }: ItemRowProps & { issue: Issue }) {
  return (
    <Row
      icon={<CircleDot aria-label="Issue" className="size-4 text-success" />}
      title={issue.title}
      url={issue.url}
      number={issue.number}
      live={live}
      quiet={quiet}
      edge={edge}
      repo={showRepo ? issue.repo : undefined}
      age={<Age iso={issue.updatedAt} />}
      meta={<CommonMeta item={issue} />}
      reason={
        <>
          <ClaudeAction issue={issue} />
          {reason}
        </>
      }
    />
  );
}

/** Something that needs you, with why. */
export function TaskRow({ task, showRepo, live }: LiveProp & { task: Task; showRepo?: boolean }) {
  const reason = <Reason tone={task.tone}>{task.reason}</Reason>;
  if (task.kind === "pr")
    return <PrRow pr={task.item} perspective="author" reason={reason} edge={task.stat} showRepo={showRepo} live={live} />;
  if (task.kind === "issue") return <IssueRow issue={task.item} reason={reason} edge={task.stat} showRepo={showRepo} live={live} />;
  return <AlertRow alert={task.item} reason={reason} edge={task.stat} showRepo={showRepo} live={live} />;
}

/** Something that can wait. */
export function LaterRow({ item, showRepo, live }: LiveProp & { item: LaterItem; showRepo?: boolean }) {
  if ("severity" in item) return <AlertRow alert={item} showRepo={showRepo} live={live} quiet />;
  if (item.kind === "issue") return <IssueRow issue={item} showRepo={showRepo} live={live} quiet />;
  return <PrRow pr={item} perspective={item.mine ? "author" : "reviewer"} showRepo={showRepo} live={live} quiet />;
}

const SEVERITY_TONE: Record<Severity, Tone> = {
  critical: "danger",
  high: "orange",
  medium: "warning",
  low: "muted",
  unknown: "muted",
};

export const SOURCE: Record<AlertSource, { icon: typeof Package; label: string }> = {
  dependabot: { icon: Package, label: "Dependabot" },
  "code-scanning": { icon: Code, label: "Code scanning" },
  "secret-scanning": { icon: KeyRound, label: "Secret scanning" },
};

function AlertRow({ alert, reason, showRepo = true, quiet, edge, live }: ItemRowProps & { alert: SecurityAlert }) {
  const source = SOURCE[alert.source];
  return (
    <Row
      icon={<source.icon aria-label={source.label} className="size-4 text-muted-foreground" />}
      title={alert.title}
      url={alert.url}
      live={live}
      quiet={quiet}
      edge={edge}
      repo={showRepo ? alert.repo : undefined}
      age={<Age iso={alert.createdAt} verb="opened" flagStale={false} />}
      meta={
        <>
          <span>{source.label}</span>
          {alert.detail && <span>{alert.detail}</span>}
        </>
      }
      reason={
        reason ?? (
          <Reason tone={SEVERITY_TONE[alert.severity]}>
            <span className="capitalize">{alert.severity}</span>
          </Reason>
        )
      }
    />
  );
}

const BRANCH_REASON: Record<StaleReason, { label: string; tone: Tone; hint: string }> = {
  merged: { label: "Merged", tone: "success", hint: "Its pull request was merged: safe to delete" },
  closed: { label: "PR closed", tone: "muted", hint: "Its pull request was closed without merging" },
  idle: { label: "No PR", tone: "warning", hint: "Never had a pull request, and nothing pushed for a while" },
};

/** A branch left behind on one of your repos. Links to the branch; the pill says why it's listed. */
export function BranchRow({ branch }: { branch: StaleBranch }) {
  const reason = BRANCH_REASON[branch.reason];
  return (
    <Row
      icon={<GitBranch aria-hidden className="size-4 text-muted-foreground" />}
      title={branch.name}
      url={branch.url}
      quiet
      repo={branch.repo}
      age={<Age iso={branch.committedAt} verb="last commit" flagStale={false} />}
      meta={
        <>
          {branch.pr && (
            <a href={branch.pr.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">
              #{branch.pr.number}
            </a>
          )}
          <span>{branch.author}</span>
        </>
      }
      reason={
        <Reason tone={reason.tone} hint={reason.hint}>
          {reason.label}
        </Reason>
      }
    />
  );
}

/** A star or new watcher on one of your repos, or a new follower. Links to the person. */
export function ActivityRow({ event }: { event: ActivityEvent }) {
  const { icon: Icon, verb, className } = ACTIVITY[event.kind];
  const firstSeen = event.kind === "watch" || (event.kind === "follow" && !event.exact);
  return (
    <Row
      icon={<img src={event.user.avatarUrl} alt="" width={16} height={16} className="size-4 rounded-full" />}
      title={`${event.user.login} ${verb}`}
      url={event.user.url}
      quiet
      repo={event.kind === "follow" ? undefined : event.repo}
      age={<Age iso={event.at} verb={firstSeen ? "first seen" : verb} flagStale={false} />}
      meta={firstSeen && <span>first seen</span>}
      reason={<Icon aria-hidden className={cn("size-3.5", className)} />}
    />
  );
}

const ACTIVITY: Record<ActivityEvent["kind"], { icon: typeof Star; verb: string; className?: string }> = {
  star: { icon: Star, verb: "starred", className: "text-warning" },
  follow: { icon: UserPlus, verb: "followed you" },
  watch: { icon: Eye, verb: "is watching" },
};
