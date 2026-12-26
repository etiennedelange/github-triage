// The rules that turn GitHub data into a queue. They're ordered and deterministic: every item gets
// the first rule that fits, and shows that rule's reason. There's no score.

import type {
  ActivityEvent,
  AlertItem,
  CheckRun,
  GitHubData,
  Issue,
  IssueItem,
  Item,
  Marks,
  PrItem,
  PullRequest,
  Severity,
  Tone,
} from "./types";

export const SEVERITIES: Severity[] = ["critical", "high", "medium", "low"];
export const SEVERITY_TONE: Record<Severity, Tone> = { critical: "red", high: "orange", medium: "amber", low: "violet" };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

const DAY = 86_400_000;
export const STALE_DAYS = 14;

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const isBot = (login: string) => login === "dependabot";
export const prId = (p: { repo: string; number: number }) => `${p.repo}#${p.number}`;

type Rule = { rank: number; reason: string; label: string; tone: Tone; needsYou: boolean };

function prRule(pr: PullRequest, checks: CheckRun[], mine: boolean, requested: boolean, now: number): Rule {
  const failing = checks.filter((c) => c.conclusion === "failure").length;
  const running = checks.some((c) => c.conclusion === "running");
  const idle = Math.floor((now - Date.parse(pr.updatedAt)) / DAY);
  const stale = idle >= STALE_DAYS ? `, untouched for ${idle} days` : "";
  if (mine && failing)
    return {
      rank: 2,
      reason: `${plural(failing, "check")} failing${stale}`,
      label: `${plural(failing, "check")} failing`,
      tone: "red",
      needsYou: true,
    };
  if (mine && !pr.mergeable)
    return { rank: 3, reason: `Conflicts with ${pr.base}${stale}`, label: "Conflicts", tone: "amber", needsYou: true };
  if (requested) {
    const approved = pr.reviewDecision === "approved";
    return {
      rank: approved ? 5 : 4,
      reason: approved ? "Your review requested, already approved by someone else" : "Your review requested",
      label: approved ? "Approved" : "Needs review",
      tone: approved ? "green" : "violet",
      needsYou: true,
    };
  }
  if (mine && pr.reviewDecision === "changes_requested")
    return { rank: 5, reason: "A reviewer asked for changes", label: "Changes requested", tone: "amber", needsYou: true };
  if (pr.reviewDecision === "approved" && !pr.draft && !failing && !running && pr.mergeable)
    return { rank: 6, reason: "Approved, checks passing, no conflicts", label: "Ready to merge", tone: "green", needsYou: true };
  if (failing)
    return {
      rank: 9,
      reason: `${plural(failing, "check")} failing on ${pr.author}’s pull request`,
      label: `${plural(failing, "check")} failing`,
      tone: "red",
      needsYou: false,
    };
  return { rank: 11, reason: "Waiting on someone else", label: pr.draft ? "Draft" : "Waiting", tone: "plain", needsYou: false };
}

function toPr(pr: PullRequest, data: GitHubData, now: number): PrItem {
  const checks = data.checks.filter((c) => c.repo === pr.repo && c.pr === pr.number);
  const mine = pr.author === data.viewer;
  const reviewRequested = pr.reviewers.includes(data.viewer);
  const { label, tone, ...rule } = prRule(pr, checks, mine, reviewRequested, now);
  return {
    kind: "pr",
    id: prId(pr),
    repo: pr.repo,
    title: pr.title,
    at: pr.updatedAt,
    ...rule,
    status: { label, tone },
    pr,
    checks,
    mine,
    reviewRequested,
    search: `${pr.title} #${pr.number} ${pr.repo} ${pr.author} ${pr.head} ${pr.labels.join(" ")}`.toLowerCase(),
  };
}

function toIssue(issue: Issue, viewer: string): IssueItem {
  const assigned = issue.assignees.includes(viewer);
  const taken = issue.assignees.length > 0;
  return {
    kind: "issue",
    id: prId(issue),
    repo: issue.repo,
    title: issue.title,
    at: issue.updatedAt,
    rank: assigned ? 7 : 10,
    reason: assigned ? "Assigned to you" : taken ? `Assigned to ${issue.assignees.join(", ")}` : "Nobody is assigned",
    status: assigned ? { label: "Assigned", tone: "violet" } : { label: taken ? "Taken" : "Unassigned", tone: "plain" },
    needsYou: assigned,
    issue,
    assigned,
    search: `${issue.title} #${issue.number} ${issue.repo} ${issue.author} ${issue.labels.join(" ")}`.toLowerCase(),
  };
}

const ALERT_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 8, low: 8.5 };

/** Everything open, most urgent first. Pinned items lead. */
export function buildItems(data: GitHubData, marks: Marks = {}, now = Date.now()): Item[] {
  const alerts = (data.alerts ?? []).map((alert): AlertItem => ({
    kind: "alert",
    id: alert.id,
    repo: alert.repo,
    title: alert.title,
    at: alert.createdAt,
    rank: ALERT_RANK[alert.severity],
    reason: `${SEVERITY_LABEL[alert.severity]} security alert`,
    status: { label: SEVERITY_LABEL[alert.severity], tone: SEVERITY_TONE[alert.severity] },
    needsYou: alert.severity === "critical" || alert.severity === "high",
    alert,
    search: `${alert.title} ${alert.repo} ${alert.source} ${alert.severity} ${alert.where}`.toLowerCase(),
  }));
  const items: Item[] = [
    ...alerts,
    ...data.prs.map((pr) => toPr(pr, data, now)),
    ...data.issues.map((issue) => toIssue(issue, data.viewer)),
  ];
  const pin = (i: Item) => (marks[i.id]?.pinned ? 0 : 1);
  return items.toSorted((a, b) => pin(a) - pin(b) || a.rank - b.rank || b.at.localeCompare(a.at));
}

export type Placement = "active" | "reviewed" | "snoozed" | "dismissed";
export function placement(id: string, marks: Marks, now = Date.now()): Placement {
  const mark = marks[id];
  if (mark?.dismissed) return "dismissed";
  if (mark?.snoozedUntil && mark.snoozedUntil > now) return "snoozed";
  return mark?.reviewed ? "reviewed" : "active";
}

export const isReady = (i: Item) => i.kind === "pr" && i.status.label === "Ready to merge";
export const isFailing = (i: Item) => i.kind === "pr" && i.checks.some((c) => c.conclusion === "failure");
export const isReview = (i: Item) => i.kind === "pr" && i.reviewRequested;
export const isMine = (i: Item) => (i.kind === "pr" && i.mine) || (i.kind === "issue" && i.assigned);
export const isBlocked = (i: Item): i is PrItem => i.kind === "pr" && (isFailing(i) || !i.pr.mergeable);
const isCritical = (i: Item): i is AlertItem => i.kind === "alert" && i.alert.severity === "critical";

export const INBOX_VIEWS = {
  all: { label: "Needs you", match: (i: Item) => i.needsYou },
  reviews: { label: "Reviews requested", match: isReview },
  changes: {
    label: "Changes requested",
    match: (i: Item) => i.kind === "pr" && i.mine && i.pr.reviewDecision === "changes_requested",
  },
  failing: { label: "Failing checks", match: isFailing },
  security: { label: "Security", match: (i: Item) => i.kind === "alert" },
  assigned: { label: "Assigned to me", match: (i: Item) => i.kind === "issue" && i.assigned },
  ready: { label: "Ready to merge", match: isReady },
  everything: { label: "Everything open", match: () => true },
} as const;
export type InboxView = keyof typeof INBOX_VIEWS | "snoozed" | "done";
export const isInboxView = (v: string): v is InboxView => v in INBOX_VIEWS || v === "snoozed" || v === "done";

/** One list for both the count and the rows, so they always agree. */
export function inboxItems(items: Item[], view: InboxView, marks: Marks, now = Date.now()): Item[] {
  const where = (i: Item) => placement(i.id, marks, now);
  if (view === "snoozed") return items.filter((i) => where(i) === "snoozed");
  if (view === "done") return items.filter((i) => where(i) === "dismissed" || where(i) === "reviewed");
  return items.filter((i) => where(i) === "active" && INBOX_VIEWS[view].match(i));
}

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const inWords = (n: number) => NUMBER_WORDS[n] ?? String(n);
const list = (parts: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(parts);

/** "Prototype pollution" as it reads mid-sentence; acronyms keep their capitals. */
const midSentence = (title: string) => (/^[A-Z][a-z]/.test(title) ? title[0].toLowerCase() + title.slice(1) : title);

export type Lead = {
  headline: string;
  body: string;
  action?: { label: string; item?: string; href: string };
};

/** The top story: the most urgent thing there is, or an honest all-clear. `items` are the active ones. */
export function leadStory(items: Item[], alertsChecked: boolean): Lead {
  const critical = items.filter(isCritical);
  if (critical.length) {
    const n = critical.length;
    return {
      headline: `${inWords(n)} critical security ${n === 1 ? "alert needs" : "alerts need"} your attention.`,
      body: `${list(critical.slice(0, 3).map((a, i) => `${i ? midSentence(a.title) : a.title} in ${a.repo}`))}. ${critical[0].alert.fix}`,
      action: { label: n === 1 ? "Open the alert" : "Open the first alert", item: critical[0].id, href: "#security" },
    };
  }
  const caveat = alertsChecked ? "" : " Security alerts couldn’t be checked, so there may be more.";
  const blocked = items.filter((i) => isBlocked(i) && i.mine);
  if (blocked.length) {
    const n = blocked.length;
    return {
      headline: `${inWords(n)} of your pull requests can’t move forward.`,
      body: `${list(blocked.slice(0, 3).map((i) => `${i.title} (${i.reason.toLowerCase()})`))}.${caveat}`,
      action: { label: "Open the first one", item: blocked[0].id, href: "#my-work" },
    };
  }
  const reviews = items.filter(isReview);
  if (reviews.length) {
    const n = reviews.length;
    return {
      headline: `${inWords(n)} pull ${n === 1 ? "request is" : "requests are"} waiting for your review.`,
      body: `The oldest is ${reviews.at(-1)!.title} in ${reviews.at(-1)!.repo}.${caveat}`,
      action: { label: "Start reviewing", item: reviews[0].id, href: "#reviews" },
    };
  }
  const rest = items.filter((i) => i.needsYou).length;
  if (rest)
    return {
      headline: `Nothing urgent, and ${plural(rest, "smaller thing")} to pick up.`,
      body: `No critical alerts, blocked pull requests or reviews are waiting.${caveat}`,
      action: { label: "Open the inbox", href: "#inbox" },
    };
  return {
    headline: alertsChecked ? "Nothing is waiting on you." : "Nothing is waiting on you, as far as we can see.",
    body: alertsChecked ? "No alerts, reviews or blocked pull requests in the repositories you’re following." : caveat.trim(),
  };
}

export type Health = { label: "Attention" | "Watch" | "Healthy" | "Not checked"; tone: Tone; why: string };

/** A repository's health is its worst open item, and `why` names it. */
export function repoHealth(repo: string, data: GitHubData, items: Item[]): Health {
  const own = items.filter((i) => i.repo === repo);
  const main = data.checks.filter((c) => c.repo === repo && c.pr === undefined && c.conclusion === "failure");
  const severe = own.filter((i) => i.kind === "alert" && i.needsYou).length;
  const failing = own.filter(isFailing).length;
  const conflicts = own.filter((i) => i.kind === "pr" && !i.pr.mergeable).length;
  const minor = own.filter((i) => i.kind === "alert" && !i.needsYou).length;
  const why = [
    severe && plural(severe, "critical or high alert"),
    main.length && `${main[0].name} failing on the default branch`,
    failing && plural(failing, "pull request with failing checks", "pull requests with failing checks"),
    conflicts && plural(conflicts, "pull request with conflicts", "pull requests with conflicts"),
    minor && plural(minor, "lower alert"),
  ].filter((w): w is string => Boolean(w));
  if (severe || main.length) return { label: "Attention", tone: "red", why: why.join(", ") };
  if (why.length) return { label: "Watch", tone: "amber", why: why.join(", ") };
  if (data.alerts === null) return { label: "Not checked", tone: "plain", why: "Security alerts couldn’t be checked" };
  return { label: "Healthy", tone: "green", why: "No open alerts, failing checks or conflicts" };
}

/** Limits the data to some repositories; an empty scope means all of them. */
export function scoped(data: GitHubData, scope: string[]): GitHubData {
  if (!scope.length) return data;
  const own = <T extends { repo: string }>(all: T[]) => all.filter((x) => scope.includes(x.repo));
  return {
    ...data,
    repos: data.repos.filter((r) => scope.includes(r.id)),
    prs: own(data.prs),
    issues: own(data.issues),
    alerts: data.alerts && own(data.alerts),
    checks: own(data.checks),
    branches: own(data.branches),
    activity: own(data.activity),
  };
}

/** Work first, stars after, newest first within each: social news never outranks a failure. */
export const signals = (activity: ActivityEvent[]) =>
  activity.toSorted((a, b) => Number(a.kind === "star") - Number(b.kind === "star") || b.at.localeCompare(a.at));
