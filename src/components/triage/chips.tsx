// The small pieces rows and the inspector share: chips, CI, diff size, ages, and an icon for each thing.

import {
  AlarmClock,
  Check,
  CircleDashed,
  CircleDot,
  Code,
  Eye,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestArrow,
  GitPullRequestDraft,
  Inbox,
  KeyRound,
  Package,
  ScanEye,
  ShieldAlert,
  Siren,
  Star,
  UserPlus,
  UserRound,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { repoLabel } from "@/lib/search";
import { isStale, relativeAge, type AlertSource, type ChecksState, type PullRequest, type Severity } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { QueueId, Tone, WorkItem } from "@/lib/workbench";

import { useWorkbench } from "./context";

/** A state, in its tone and in words. No box: rows of outlined pills read as buttons. */
export function Chip({ tone, title, children, className }: { tone: Tone; title?: string; children: ReactNode; className?: string }) {
  return (
    <span
      data-tone={tone}
      title={title}
      className={cn("inline-flex h-5.5 shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap text-tone", className)}
    >
      {children}
    </span>
  );
}

/** A repo, without the owner when it's you. Short of room, it's cut from the start: the owner goes before the name. */
export function RepoName({ repo, className }: { repo: string; className?: string }) {
  const { viewer } = useWorkbench();
  const [owner, name] = repo.split("/");
  return (
    <span translate="no" title={repo} className={cn("block min-w-0 font-mono", className)}>
      {/* Right to left puts the ellipsis first; the slug inside still reads left to right. A whole number of
          characters wide, or the part of one that's left over would push a cut name out of line. The spare
          bits keep a name that fits from being cut by a rounding error. */}
      <span dir="rtl" className="block max-w-[calc(round(down,100%+0.1px,1ch)+1px)] truncate text-left">
        <bdi dir="ltr">
          {repoLabel(repo, viewer) === repo && <span className="text-muted-foreground">{owner}/</span>}
          {name}
        </bdi>
      </span>
    </span>
  );
}

const CI: Record<Exclude<ChecksState, "none">, { icon: LucideIcon; tone: Tone; word: string }> = {
  passing: { icon: Check, tone: "slate", word: "Passing" },
  failing: { icon: X, tone: "crimson", word: "Failing" },
  pending: { icon: CircleDashed, tone: "slate", word: "Pending" },
};

/** Only ever about the checks; the review and merge state has a chip of its own. Nothing if none ran. */
export function CiChip({ state, className }: { state: ChecksState; className?: string }) {
  if (state === "none") return null;
  const { icon: Icon, tone, word } = CI[state];
  return (
    <Chip tone={tone} className={className}>
      {/* Passing is the normal case, so only its tick is green. */}
      <Icon aria-hidden className={cn("size-3.5", state === "passing" && "text-emerald")} />
      CI: {word}
    </Chip>
  );
}

/** Where a pull request stands apart from its checks. `asked`: it's your review it needs. */
export function PrStateChip({ pr, mine, asked }: { pr: PullRequest; mine: boolean; asked?: boolean }) {
  const [tone, words]: [Tone, string] = pr.isDraft
    ? ["slate", "Draft"]
    : pr.conflicting
      ? ["amber", "Merge conflicts"]
      : pr.review === "CHANGES_REQUESTED"
        ? ["amber", "Changes requested"]
        : pr.review === "APPROVED"
          ? ["emerald", "Approved"]
          : [asked ? "blue" : "slate", mine ? "Awaiting review" : "Needs review"];
  return <Chip tone={tone}>{words}</Chip>;
}

const SEVERITY_TONE: Record<Severity, Tone> = { critical: "crimson", high: "amber", medium: "slate", low: "slate", unknown: "slate" };

export function SeverityChip({ severity }: { severity: Severity }) {
  return (
    <Chip tone={SEVERITY_TONE[severity]}>{severity === "unknown" ? "No severity" : severity[0].toUpperCase() + severity.slice(1)}</Chip>
  );
}

export const BRANCH_STATE = {
  merged: { tone: "emerald", words: "Merged", hint: "Its pull request was merged and nothing was pushed since" },
  closed: { tone: "slate", words: "PR closed", hint: "Its pull request was closed without merging, and nothing was pushed since" },
  idle: { tone: "amber", words: "No PR", hint: "No open pull request, and nothing pushed for 14+ days" },
} as const satisfies Record<string, { tone: Tone; words: string; hint: string }>;

export const SOURCE: Record<AlertSource, { icon: LucideIcon; label: string }> = {
  dependabot: { icon: Package, label: "Dependabot" },
  "code-scanning": { icon: Code, label: "Code scanning" },
  "secret-scanning": { icon: KeyRound, label: "Secret scanning" },
};

/** Longer for bigger changes, on a log scale: 10 lines and 1,000 both have to fit. */
const sizeWidth = (lines: number) => `${Math.min(64, Math.max(8, Math.round(Math.log2(lines + 1) * 6)))}px`;

export function DiffStat({ pr, bar }: { pr: PullRequest; bar?: boolean }) {
  const total = pr.additions + pr.deletions;
  return (
    <span className="inline-flex flex-col items-end gap-1 font-mono text-xs leading-none whitespace-nowrap">
      <span>
        <span className="text-emerald">+{pr.additions}</span> <span className="text-crimson">-{pr.deletions}</span>
      </span>
      {bar && total > 0 && (
        <span aria-hidden className="flex h-[3px] gap-px" style={{ width: sizeWidth(total) }}>
          <span className="bg-emerald" style={{ flexGrow: pr.additions }} />
          <span className="bg-crimson" style={{ flexGrow: pr.deletions }} />
        </span>
      )}
    </span>
  );
}

/** `stale`: say in amber when it's been 14 days. */
export function Age({ iso, verb = "Updated", stale: flag }: { iso: string; verb?: string; stale?: boolean }) {
  const stale = flag && isStale(iso);
  return (
    <time
      dateTime={iso}
      title={`${verb} ${new Date(iso).toLocaleString()}`}
      className={cn("whitespace-nowrap tabular-nums", stale && "text-amber")}
    >
      {relativeAge(iso)} ago{stale && ", stale"}
    </time>
  );
}

export const QUEUE_ICON: Record<QueueId, LucideIcon> = {
  emergency: Siren,
  review: ScanEye,
  action: Wrench,
  merge: GitMerge,
  intake: Inbox,
  hygiene: GitBranch,
  assigned: UserRound,
  alerts: ShieldAlert,
  incoming: GitPullRequestArrow,
  waiting: GitPullRequestDraft,
  activity: Star,
  snoozed: AlarmClock,
};

/** What kind of thing it is, never how it's doing. */
export function iconOf(item: WorkItem): { icon: LucideIcon; label: string } {
  switch (item.kind) {
    case "pr":
      return item.pr.isDraft ? { icon: GitPullRequestDraft, label: "Draft pull request" } : { icon: GitPullRequest, label: "Pull request" };
    case "issue":
      return { icon: CircleDot, label: "Issue" };
    case "alert":
      return SOURCE[item.alert.source];
    case "branch":
      return { icon: GitBranch, label: "Branch" };
    case "event":
      return { icon: { star: Star, watch: Eye, follow: UserPlus }[item.event.kind], label: "Activity" };
  }
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-sm border bg-muted px-1 font-mono text-xs text-muted-foreground",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
