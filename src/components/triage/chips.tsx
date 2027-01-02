// The small pieces rows and the inspector share: chips, CI, diff size, ages, and an icon for each thing.

import {
  AlarmClock,
  Check,
  CircleDashed,
  CircleHelp,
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

/** In a list only what is wrong is coloured: good news is what the group it stands in already says. */
const quieted = (tone: Tone): Tone => (tone === "crimson" || tone === "amber" ? tone : "slate");

/** A state, in its tone and in words. No box: rows of outlined pills read as buttons. `quiet`: in a list. */
export function Chip({ tone, title, quiet, children }: { tone: Tone; title?: string; quiet?: boolean; children: ReactNode }) {
  const shown = quiet ? quieted(tone) : tone;
  return (
    <span
      data-tone={shown}
      title={title}
      className={cn(
        "inline-flex h-5.5 shrink-0 items-center gap-1.5 text-[13px] whitespace-nowrap text-tone",
        shown !== "slate" && "font-medium",
      )}
    >
      {children}
    </span>
  );
}

/** A repo, without the owner when it's you. Short of room, the owner is cut before the name. */
export function RepoName({ repo, className }: { repo: string; className?: string }) {
  const { viewer } = useWorkbench();
  const [owner, name] = repo.split("/");
  return (
    <span translate="no" title={repo} className={cn("flex min-w-0", className)}>
      {repoLabel(repo, viewer) === repo && (
        <>
          <span className="min-w-0 shrink-[9999] truncate text-muted-foreground">{owner}</span>
          <span className="shrink-0 text-muted-foreground">/</span>
        </>
      )}
      <span className="min-w-0 truncate">{name}</span>
    </span>
  );
}

const CI: Record<Exclude<ChecksState, "none">, { icon: LucideIcon; tone: Tone; word: string }> = {
  passing: { icon: Check, tone: "slate", word: "Passing" },
  failing: { icon: X, tone: "crimson", word: "Failing" },
  pending: { icon: CircleDashed, tone: "slate", word: "Pending" },
  unknown: { icon: CircleHelp, tone: "slate", word: "Not visible" },
};

export const ciWords = (state: Exclude<ChecksState, "none">) => `CI: ${CI[state].word}`;

/** Only ever about the checks; the review and merge state has a chip of its own. Nothing if none ran. */
export function CiChip({ state }: { state: ChecksState }) {
  if (state === "none") return null;
  const { icon: Icon, tone } = CI[state];
  return (
    <Chip tone={tone}>
      {/* Passing is the normal case, so only its tick is green. */}
      <Icon aria-hidden className={cn("size-3.5", state === "passing" && "text-emerald")} />
      {ciWords(state)}
    </Chip>
  );
}

/** Where a pull request stands apart from its checks. `asked`: it's your review it needs. */
export function PrStateChip({ pr, mine, asked, quiet }: { pr: PullRequest; mine: boolean; asked?: boolean; quiet?: boolean }) {
  const [tone, words] = prState(pr, mine, asked);
  return (
    <Chip tone={tone} quiet={quiet}>
      {words}
    </Chip>
  );
}

export function prState(pr: PullRequest, mine: boolean, asked?: boolean): [Tone, string] {
  return pr.isDraft
    ? ["slate", "Draft"]
    : pr.conflicting
      ? ["amber", "Merge conflicts"]
      : pr.review === "CHANGES_REQUESTED"
        ? ["amber", "Changes requested"]
        : pr.review === "APPROVED"
          ? ["emerald", "Approved"]
          : [asked ? "blue" : "slate", mine ? "Awaiting review" : "Needs review"];
}

const SEVERITY_TONE: Record<Severity, Tone> = { critical: "crimson", high: "amber", medium: "slate", low: "slate", unknown: "slate" };

export const severityWords = (s: Severity) => (s === "unknown" ? "No severity" : s[0].toUpperCase() + s.slice(1));

export function SeverityChip({ severity }: { severity: Severity }) {
  return <Chip tone={SEVERITY_TONE[severity]}>{severityWords(severity)}</Chip>;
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

export function DiffStat({ pr, quiet }: { pr: PullRequest; quiet?: boolean }) {
  return (
    <span className="font-mono text-[0.93em] whitespace-nowrap">
      <span className={cn(!quiet && "text-emerald")}>+{pr.additions}</span>{" "}
      <span className={cn(!quiet && "text-crimson")}>-{pr.deletions}</span>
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
