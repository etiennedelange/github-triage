// The board's sorting rules: every open item is either something you do next (grouped by the
// verb for it) or something that can wait. Pure, so both views and the tests share it.

import type { StaleBranch } from "./github/branches";
import type { RepoOpen } from "./github/inbox";
import { filterByRepo, prNextStep, sortAlerts, sortByNextStep, type Issue, type PullRequest, type SecurityAlert } from "./triage";

export type BoardInput = {
  review: PullRequest[];
  mine: PullRequest[];
  incoming: PullRequest[];
  assigned: Issue[];
  untriaged: Issue[];
  alerts: SecurityAlert[];
  branches: StaleBranch[];
};

type TaskTone = "danger" | "orange" | "success" | "muted";

/** One thing to do. `reason` says in words why it's in its group. */
export type Task = { url: string; title: string; repo: string; reason: string; tone: TaskTone } & (
  | { kind: "pr"; item: PullRequest }
  | { kind: "issue"; item: Issue }
  | { kind: "alert"; item: SecurityAlert }
);

/** What you'd do about it, in the order you'd do it. */
export const ACTIONS = ["secure", "fix", "review", "merge", "work"] as const;
export type Action = (typeof ACTIONS)[number];

export type Board = {
  now: Record<Action, Task[]>;
  later: {
    untriaged: Issue[];
    incoming: PullRequest[];
    alerts: SecurityAlert[];
    waiting: PullRequest[];
    drafts: PullRequest[];
    branches: StaleBranch[];
  };
};

/** An issue, pull request or alert that can wait. `mine`: you wrote the pull request. */
export type LaterItem = Issue | (PullRequest & { mine?: boolean }) | SecurityAlert;

/** What can wait on the board, except branches, newest work first and your own drafts last. */
export const laterItems = ({ later }: Board): LaterItem[] => [
  ...later.untriaged,
  ...later.incoming,
  ...later.waiting.map((pr) => ({ ...pr, mine: true })),
  ...later.alerts,
  ...later.drafts.map((pr) => ({ ...pr, mine: true })),
];

const prTask = (item: PullRequest, reason: string, tone: TaskTone): Task => ({
  kind: "pr",
  url: item.url,
  title: item.title,
  repo: item.repo,
  reason,
  tone,
  item,
});

const isUrgent = (a: SecurityAlert) => a.severity === "critical" || a.severity === "high";

function alertTask(item: SecurityAlert): Task {
  const severity = item.severity === "critical" ? "Critical" : "High";
  return {
    kind: "alert",
    url: item.url,
    title: item.title,
    repo: item.repo,
    reason: item.source === "secret-scanning" ? `${severity}, leaked secret` : severity,
    tone: item.severity === "critical" ? "danger" : "orange",
    item,
  };
}

function fixTask(pr: PullRequest): Task[] {
  switch (prNextStep(pr)) {
    case "fix-checks":
      return [prTask(pr, "Checks are failing", "danger")];
    case "resolve-conflicts":
      return [prTask(pr, "Has merge conflicts", "orange")];
    case "address-review":
      return [prTask(pr, "Changes requested", "orange")];
    default:
      return [];
  }
}

const mergeable = (pr: PullRequest) => prNextStep(pr) === "merge";

export function buildBoard(input: BoardInput): Board {
  const mine = sortByNextStep(input.mine);
  const alerts = sortAlerts(input.alerts);
  return {
    now: {
      secure: alerts.filter(isUrgent).map(alertTask),
      fix: mine.flatMap(fixTask),
      review: input.review.map((pr) => prTask(pr, `From ${pr.author}`, "muted")),
      // Someone else's PR on your repo is yours to merge too, once it's approved.
      merge: [...mine, ...input.incoming]
        .filter(mergeable)
        .map((pr) => prTask(pr, pr.checks === "passing" ? "Approved, checks pass" : "Approved, no checks", "success")),
      work: input.assigned.map((item) => ({
        kind: "issue",
        url: item.url,
        title: item.title,
        repo: item.repo,
        reason: `From ${item.author}`,
        tone: "muted",
        item,
      })),
    },
    later: {
      untriaged: input.untriaged,
      incoming: input.incoming.filter((pr) => !mergeable(pr)),
      // Includes alerts of unknown severity, so none goes missing.
      alerts: alerts.filter((a) => !isUrgent(a)),
      waiting: mine.filter((pr) => prNextStep(pr) === "wait"),
      drafts: mine.filter((pr) => prNextStep(pr) === "draft"),
      branches: input.branches,
    },
  };
}

export function filterBoard({ now, later }: Board, repo: string | undefined): Board {
  if (!repo) return { now, later };
  return {
    now: {
      secure: filterByRepo(now.secure, repo),
      fix: filterByRepo(now.fix, repo),
      review: filterByRepo(now.review, repo),
      merge: filterByRepo(now.merge, repo),
      work: filterByRepo(now.work, repo),
    },
    later: {
      untriaged: filterByRepo(later.untriaged, repo),
      incoming: filterByRepo(later.incoming, repo),
      alerts: filterByRepo(later.alerts, repo),
      waiting: filterByRepo(later.waiting, repo),
      drafts: filterByRepo(later.drafts, repo),
      branches: filterByRepo(later.branches, repo),
    },
  };
}

/** Everything to do, in order. */
export const allTasks = (board: Board): Task[] => ACTIONS.flatMap((a) => board.now[a]);

export type RepoLoad = RepoOpen & { now: number; later: number };

export const NONE_UNLISTED = { prs: 0, issues: 0 };
const waiting = (l: RepoLoad) => l.later + l.unlisted.prs + l.unlisted.issues;
/** Nothing open at all. */
export const isQuiet = (l: RepoLoad) => l.now + waiting(l) === 0;

/** How much each repo holds, the ones that need you most first. `repos`: all of yours, so quiet ones are listed too. */
export function repoLoads(board: Board, repos: RepoOpen[] = []): RepoLoad[] {
  const loads = new Map<string, RepoLoad>(repos.map((r) => [r.repo, { ...r, now: 0, later: 0 }]));
  const add = (repo: string, key: "now" | "later") => {
    const load = loads.get(repo) ?? { repo, now: 0, later: 0, unlisted: NONE_UNLISTED };
    load[key]++;
    loads.set(repo, load);
  };
  for (const t of allTasks(board)) add(t.repo, "now");
  for (const list of Object.values(board.later)) for (const i of list) add(i.repo, "later");
  return [...loads.values()].sort((a, b) => b.now - a.now || waiting(b) - waiting(a) || a.repo.localeCompare(b.repo));
}
