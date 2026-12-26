// What Dispatch knows about GitHub, and what it keeps for you. GitHub's entities and your personal
// triage marks are separate types on purpose: a mark never changes anything on GitHub.

export type Tone = "red" | "amber" | "orange" | "green" | "violet" | "plain";

export type Repository = {
  /** owner/name */
  id: string;
  defaultBranch: string;
  visibility: "public" | "private";
  lastActivityAt: string;
  /** Commits a day, oldest first, for the last 14 days. */
  commits: number[];
};

export type CheckConclusion = "success" | "failure" | "running";
export type CheckRun = {
  id: string;
  repo: string;
  /** The pull request it ran for; without one it ran on the default branch. */
  pr?: number;
  name: string;
  conclusion: CheckConclusion;
  at: string;
  /** The line that explains a failure. */
  summary?: string;
};

export type PullRequest = {
  repo: string;
  number: number;
  title: string;
  author: string;
  draft: boolean;
  body: string;
  createdAt: string;
  updatedAt: string;
  reviewDecision: "approved" | "changes_requested" | "review_required";
  reviewers: string[];
  mergeable: boolean;
  additions: number;
  deletions: number;
  changedFiles: number;
  labels: string[];
  head: string;
  base: string;
};

export type Issue = {
  repo: string;
  number: number;
  title: string;
  author: string;
  assignees: string[];
  labels: string[];
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type Severity = "critical" | "high" | "medium" | "low";
export type SecurityAlert = {
  id: string;
  repo: string;
  source: "Secret scanning" | "Code scanning" | "Dependabot";
  title: string;
  severity: Severity;
  createdAt: string;
  /** File, or package and version. */
  where: string;
  detail: string;
  fix: string;
};

export type Branch = {
  repo: string;
  name: string;
  lastCommitAt: string;
  aheadBy: number;
  behindBy: number;
  author: string;
  why: string;
};

export type ActivityKind = "star" | "ready" | "assigned" | "review" | "failed" | "changes" | "alert" | "push";
export type ActivityEvent = {
  id: string;
  repo: string;
  actor?: string;
  kind: ActivityKind;
  text: string;
  /** The triage item it's about. */
  subject?: string;
  at: string;
};

export type GitHubData = {
  viewer: string;
  repos: Repository[];
  prs: PullRequest[];
  issues: Issue[];
  /** null: GitHub didn't let us check. Never the same as "none found". */
  alerts: SecurityAlert[] | null;
  checks: CheckRun[];
  branches: Branch[];
  activity: ActivityEvent[];
};

/** Your own state for one item, kept in this browser. */
export type Mark = { pinned?: boolean; reviewed?: boolean; dismissed?: boolean; snoozedUntil?: number };
export type Marks = Record<string, Mark>;

type ItemBase = {
  id: string;
  repo: string;
  title: string;
  at: string;
  /** Lower is more urgent; the order of the rules in triage.ts. */
  rank: number;
  /** Why it's here, in words. */
  reason: string;
  status: { label: string; tone: Tone };
  needsYou: boolean;
  search: string;
};
export type PrItem = ItemBase & { kind: "pr"; pr: PullRequest; checks: CheckRun[]; mine: boolean; reviewRequested: boolean };
export type IssueItem = ItemBase & { kind: "issue"; issue: Issue; assigned: boolean };
export type AlertItem = ItemBase & { kind: "alert"; alert: SecurityAlert };
export type Item = PrItem | IssueItem | AlertItem;
