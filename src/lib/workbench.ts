// The one dataset behind the workbench: every pull request, issue, alert, branch and event as an
// item with a single home queue. The stream and every count come from it through `matches`, so a
// count is always the number of rows you get by clicking it. Pure, for the tests.

import type { ActivityEvent } from "./github/activity";
import type { StaleBranch } from "./github/branches";
import type { RepoOpen } from "./github/inbox";
import { isStale, prNextStep, sortAlerts, sortByNextStep, type Issue, type PullRequest, type SecurityAlert } from "./triage";

/** Colour by meaning; see DESIGN.md. */
export type Tone = "crimson" | "blue" | "amber" | "emerald" | "violet" | "slate";

type QueueSpec = {
  /** In the rail. */
  label: string;
  /** Heads its group in the stream. */
  title: string;
  tone: Tone;
  /** In the inbox while "Action required" is on. */
  actionable: boolean;
  empty: string;
};

/** In the order the inbox shows them. */
export const QUEUES = {
  emergency: {
    label: "Emergency alerts",
    title: "Immediate emergency",
    tone: "crimson",
    actionable: true,
    empty: "No leaked secrets or critical alerts.",
  },
  review: {
    label: "Needs review",
    title: "Needs your review",
    tone: "blue",
    actionable: true,
    empty: "Nobody is waiting for your review.",
  },
  action: {
    label: "Your PRs to fix",
    title: "Your pull requests to fix",
    tone: "amber",
    actionable: true,
    empty: "None of your pull requests need fixing.",
  },
  merge: {
    label: "Ready to merge",
    title: "Ready to merge",
    tone: "emerald",
    actionable: true,
    empty: "Nothing is approved and waiting to merge.",
  },
  intake: {
    label: "Unassigned intake",
    title: "Unassigned intake",
    tone: "slate",
    actionable: true,
    empty: "Every open issue has someone on it.",
  },
  hygiene: {
    label: "Stale & branch hygiene",
    title: "Branch hygiene & cleanup",
    tone: "violet",
    actionable: true,
    empty: "No branches left behind.",
  },
  assigned: {
    label: "Assigned issues",
    title: "Assigned to you",
    tone: "slate",
    actionable: false,
    empty: "No open issues are assigned to you.",
  },
  alerts: {
    label: "Security alerts",
    title: "Security alerts: high, medium, low",
    tone: "amber",
    actionable: false,
    empty: "No alerts below critical.",
  },
  waiting: {
    label: "Your open PRs",
    title: "Your open pull requests",
    tone: "slate",
    actionable: false,
    empty: "You have no other open pull requests.",
  },
  incoming: {
    label: "Incoming & bot PRs",
    title: "Incoming & bot pull requests",
    tone: "slate",
    actionable: false,
    empty: "No open pull requests from other people or bots.",
  },
  activity: {
    label: "Starred activity",
    title: "Stars, watchers & followers",
    tone: "slate",
    actionable: false,
    empty: "No new stars, watchers or followers.",
  },
  snoozed: { label: "Snoozed & triaged", title: "Snoozed & triaged", tone: "slate", actionable: false, empty: "Nothing is snoozed." },
} as const satisfies Record<string, QueueSpec>;
export type QueueId = keyof typeof QUEUES;
export const QUEUE_IDS = Object.keys(QUEUES) as QueueId[];
export const isQueue = (s: string | null): s is QueueId => s !== null && Object.hasOwn(QUEUES, s);

/** The rail's order. Snoozed joins it only while something is. */
export const RAIL_QUEUES: QueueId[] = [
  "emergency",
  "review",
  "action",
  "merge",
  "waiting",
  "incoming",
  "assigned",
  "intake",
  "alerts",
  "hygiene",
  "activity",
];
/** Shown only when picked: never part of the inbox. */
const ASIDE = new Set<QueueId>(["activity", "snoozed"]);

export const PRIORITIES = ["critical", "high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const isPriority = (s: string | null): s is Priority => (PRIORITIES as readonly (string | null)[]).includes(s);

/** Kept in this browser: GitHub has nowhere to put them. `at`: the issue's last update, so news brings it back. */
export type Mark = { kind: "snoozed"; until: number } | { kind: "triaged"; at: string };
export type Marks = Record<string, Mark>;

type Base = {
  /** Its URL on GitHub, or a key of its own for an event. */
  id: string;
  url: string;
  title: string;
  /** Empty for a follower: that's about you, not a repo. */
  repo: string;
  queue: QueueId;
  /** The queue it goes back to; the same one unless it's snoozed. */
  home: QueueId;
  mark?: Mark;
  priority: Priority;
  tone: Tone;
  bot: boolean;
  /** Everything searchable, in lower case. */
  text: string;
};
export type WorkItem = Base &
  (
    | { kind: "pr"; pr: PullRequest; mine: boolean }
    | { kind: "issue"; issue: Issue }
    /** `fix`: the bot's open pull request that updates the package. */
    | { kind: "alert"; alert: SecurityAlert; fix?: PullRequest }
    | { kind: "branch"; branch: StaleBranch }
    | { kind: "event"; event: ActivityEvent }
  );
export type ItemOf<K extends WorkItem["kind"]> = Extract<WorkItem, { kind: K }>;

export type WorkInput = {
  viewer: string;
  review: PullRequest[];
  mine: PullRequest[];
  incoming: PullRequest[];
  assigned: Issue[];
  untriaged: Issue[];
  alerts: SecurityAlert[];
  branches: StaleBranch[];
  events: ActivityEvent[];
};

export const isBot = (login: string) => login.endsWith("[bot]") || login === "dependabot" || login === "renovate";

const EVENT_VERB = { star: "starred", watch: "is watching", follow: "followed you" } as const;

/** The bot's PR that bumps this alert's package, in the same repo. */
function fixFor(alert: SecurityAlert, prs: PullRequest[]): PullRequest | undefined {
  if (alert.source !== "dependabot") return undefined;
  // "npm/@scope/name" is an ecosystem, then the package.
  const name = alert.detail.slice(alert.detail.indexOf("/") + 1).toLowerCase();
  if (!name) return undefined;
  return prs.find(
    (pr) =>
      pr.repo === alert.repo &&
      isBot(pr.author) &&
      pr.title
        .toLowerCase()
        .split(/[\s,]+/)
        .includes(name),
  );
}

/** Every item, in the order the stream shows them. */
export function workItems(input: WorkInput, marks: Marks = {}, now = Date.now()): WorkItem[] {
  const out: WorkItem[] = [];
  const seen = new Set<string>();
  const add = (item: DistributiveOmit<WorkItem, "home" | "text" | "mark">, words: (string | number)[]) => {
    if (seen.has(item.id)) return;
    seen.add(item.id);
    const mark = marks[item.id];
    const asleep = mark && isAsleep(mark, item, now);
    out.push({
      ...item,
      home: item.queue,
      queue: asleep ? "snoozed" : item.queue,
      mark: asleep ? mark : undefined,
      text: [item.title, item.repo, ...words].join(" ").toLowerCase(),
    } as WorkItem);
  };
  const addPr = (pr: PullRequest, queue: QueueId, priority: Priority, tone: Tone, mine = false) =>
    add({ kind: "pr", id: pr.url, url: pr.url, title: pr.title, repo: pr.repo, queue, priority, tone, bot: isBot(pr.author), pr, mine }, [
      `#${pr.number}`,
      pr.author,
      ...pr.labels.map((l) => l.name),
    ]);
  const addIssue = (issue: Issue, queue: QueueId) =>
    add(
      {
        kind: "issue",
        id: issue.url,
        url: issue.url,
        title: issue.title,
        repo: issue.repo,
        queue,
        priority: "medium",
        tone: "slate",
        bot: isBot(issue.author),
        issue,
      },
      [`#${issue.number}`, issue.author, ...issue.labels.map((l) => l.name)],
    );
  const prs = [...input.incoming, ...input.review];
  const addAlert = (alert: SecurityAlert, queue: QueueId, priority: Priority, tone: Tone) =>
    add(
      {
        kind: "alert",
        id: alert.url,
        url: alert.url,
        title: alert.title,
        repo: alert.repo,
        queue,
        priority,
        tone,
        bot: false,
        alert,
        fix: fixFor(alert, prs),
      },
      [alert.source, alert.severity, alert.detail],
    );

  const alerts = sortAlerts(input.alerts);
  const mine = sortByNextStep(input.mine);
  const step = (...steps: ReturnType<typeof prNextStep>[]) => mine.filter((pr) => steps.includes(prNextStep(pr)));
  const mergeable = (pr: PullRequest) => prNextStep(pr) === "merge";

  for (const a of alerts) if (a.severity === "critical") addAlert(a, "emergency", "critical", "crimson");
  for (const pr of input.review) addPr(pr, "review", "high", "blue");
  for (const pr of step("fix-checks", "resolve-conflicts", "address-review")) addPr(pr, "action", "high", "amber", true);
  // Someone else's PR on your repo is yours to merge too, once it's approved.
  for (const pr of step("merge")) addPr(pr, "merge", "medium", "emerald", true);
  for (const pr of input.incoming.filter(mergeable)) addPr(pr, "merge", "medium", "emerald");
  for (const i of input.untriaged) addIssue(i, "intake");
  for (const b of input.branches.toSorted((x, y) => Number(x.reason === "idle") - Number(y.reason === "idle")))
    add(
      {
        kind: "branch",
        id: b.url,
        url: b.url,
        title: b.name,
        repo: b.repo,
        queue: "hygiene",
        priority: "low",
        tone: "violet",
        bot: isBot(b.author),
        branch: b,
      },
      [b.author, b.pr ? `#${b.pr.number}` : "no pr", b.reason],
    );
  for (const i of input.assigned) addIssue(i, "assigned");
  // Includes alerts of unknown severity, so none goes missing.
  for (const a of alerts)
    if (a.severity !== "critical")
      addAlert(
        a,
        "alerts",
        a.severity === "high" ? "high" : a.severity === "medium" ? "medium" : "low",
        a.severity === "high" ? "amber" : "slate",
      );
  const late = (pr: PullRequest): Tone => (isStale(pr.updatedAt, now) ? "amber" : "slate");
  for (const pr of step("wait")) addPr(pr, "waiting", "low", late(pr), true);
  for (const pr of step("draft")) addPr(pr, "waiting", "low", "slate", true);
  const rest = input.incoming.filter((pr) => !mergeable(pr));
  // Bots last, where the stream folds them into a group.
  for (const pr of rest.filter((p) => !isBot(p.author))) addPr(pr, "incoming", "low", late(pr));
  for (const pr of rest.filter((p) => isBot(p.author))) addPr(pr, "incoming", "low", "slate");
  for (const e of input.events) {
    const repo = e.kind === "follow" ? "" : e.repo;
    add(
      {
        kind: "event",
        id: `${e.kind}:${e.user.login}:${repo}`,
        url: e.user.url,
        title: `${e.user.login} ${EVENT_VERB[e.kind]}`,
        repo,
        queue: "activity",
        priority: "low",
        tone: "slate",
        bot: false,
        event: e,
      },
      [],
    );
  }
  return out;
}
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

function isAsleep(mark: Mark, item: { queue: QueueId; kind: string; issue?: Issue }, now: number): boolean {
  if (mark.kind === "snoozed") return mark.until > now;
  // Triaged says "seen, leave it unassigned": over once it's assigned to you, or something new happens.
  return item.queue === "intake" && item.issue?.updatedAt === mark.at;
}

// ---------- Filters ----------

export type Filters = {
  repo?: string;
  queue?: QueueId;
  /** This priority and anything above it. */
  priority?: Priority;
  q?: string;
  /** "Action required" is off: the inbox shows every queue. */
  all?: boolean;
  hideBots?: boolean;
};

/** Whether an item is in the stream. `ignore` a filter to count what picking another value would show. */
export function matches(item: WorkItem, f: Filters, ignore?: "repo" | "queue"): boolean {
  if (ignore !== "repo" && f.repo && item.repo !== f.repo) return false;
  if (f.priority && PRIORITIES.indexOf(item.priority) > PRIORITIES.indexOf(f.priority)) return false;
  if (f.hideBots && item.bot) return false;
  if (
    f.q &&
    !f.q
      .toLowerCase()
      .split(/\s+/)
      .every((w) => item.text.includes(w))
  )
    return false;
  if (ignore === "queue") return true;
  if (f.queue) return item.queue === f.queue;
  return !ASIDE.has(item.queue) && (f.all || QUEUES[item.queue].actionable);
}

export type Facets = {
  visible: WorkItem[];
  /** What picking a repo shows, with the other filters as they are. */
  repos: Map<string, number>;
  /** What "All repositories" shows. */
  allRepos: number;
  queues: Map<QueueId, number>;
  /** In the inbox but for "Action required". */
  held: number;
};

const tally = <K>(keys: K[]) => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<K, number>());

export function facets(items: WorkItem[], f: Filters): Facets {
  const anyRepo = items.filter((i) => matches(i, f, "repo"));
  const visible = f.repo ? anyRepo.filter((i) => i.repo === f.repo) : anyRepo;
  return {
    visible,
    repos: tally(anyRepo.map((i) => i.repo)),
    allRepos: anyRepo.length,
    queues: tally(items.filter((i) => matches(i, f, "queue")).map((i) => i.queue)),
    held: f.queue || f.all ? 0 : items.filter((i) => matches(i, { ...f, all: true })).length - visible.length,
  };
}

// ---------- Groups ----------

/** Part of a group with its own heading. `fold`: closed until asked. */
export type Section = { id: string; label?: string; hint?: string; items: WorkItem[]; fold?: boolean };
export type Group = { queue: QueueId; count: number; sections: Section[] };

/** The stream's groups, in order. They hold exactly the given items. */
export function groupItems(visible: WorkItem[]): Group[] {
  return QUEUE_IDS.flatMap((queue) => {
    const items = visible.filter((i) => i.queue === queue);
    return items.length ? [{ queue, count: items.length, sections: sectionsOf(queue, items) }] : [];
  });
}

function sectionsOf(queue: QueueId, items: WorkItem[]): Section[] {
  const parts: Section[] =
    queue === "hygiene"
      ? [
          {
            id: "done",
            label: "Ready to delete",
            hint: "The pull request was merged or closed",
            items: items.filter((i) => i.kind === "branch" && i.branch.reason !== "idle"),
          },
          {
            id: "idle",
            label: "Abandoned",
            hint: "14+ days without a commit, no pull request",
            items: items.filter((i) => i.kind === "branch" && i.branch.reason === "idle"),
          },
        ]
      : queue === "incoming"
        ? [
            { id: "people", items: items.filter((i) => !i.bot) },
            { id: "bots", label: "Bot updates", items: items.filter((i) => i.bot), fold: true },
          ]
        : queue === "waiting"
          ? [
              { id: "open", items: items.filter((i) => i.kind === "pr" && !i.pr.isDraft) },
              { id: "drafts", label: "Drafts", items: items.filter((i) => i.kind === "pr" && i.pr.isDraft) },
            ]
          : [{ id: queue, items }];
  return parts.filter((p) => p.items.length > 0);
}

// ---------- Repos ----------

export type RepoHealth = { state: "bad" | "warn" | "good" | "unknown"; words: string };

/**
 * How a repo is doing, worst first: its default branch's checks, its alerts, and your PRs on it.
 * Good only if its alerts were checked; otherwise it's unknown, never a false all-clear.
 */
export function repoHealth(items: WorkItem[], branch: RepoOpen["branch"], alertsChecked: boolean): RepoHealth {
  const count = (n: number, one: string, many: string) => (n ? [`${n} ${n === 1 ? one : many}`] : []);
  const prs = items.flatMap((i) => (i.kind === "pr" && i.home === "action" ? [prNextStep(i.pr)] : []));
  const severity = (s: string) => items.filter((i) => i.kind === "alert" && i.alert.severity === s).length;
  const bad = [
    ...(branch?.checks === "failing" ? [`${branch.name} is failing`] : []),
    ...count(severity("critical"), "critical alert", "critical alerts"),
    ...count(prs.filter((s) => s === "fix-checks").length, "pull request with failing checks", "pull requests with failing checks"),
  ];
  const warn = [
    ...count(severity("high"), "high alert", "high alerts"),
    ...count(prs.filter((s) => s === "resolve-conflicts").length, "with conflicts", "with conflicts"),
    ...count(prs.filter((s) => s === "address-review").length, "with changes requested", "with changes requested"),
  ];
  if (bad.length + warn.length) return { state: bad.length ? "bad" : "warn", words: [...bad, ...warn].join(", ") };
  return alertsChecked ? { state: "good", words: "No problems found" } : { state: "unknown", words: "Alerts not checked" };
}

/** Repos by how much they hold whatever the filters, so the list doesn't reorder as you filter. */
export function rankRepos(items: WorkItem[], repos: RepoOpen[] = []): string[] {
  const held = tally(items.filter((i) => i.repo && !ASIDE.has(i.queue)).map((i) => i.repo));
  const names = new Set([...repos.map((r) => r.repo), ...items.flatMap((i) => (i.repo ? [i.repo] : []))]);
  return [...names].toSorted((a, b) => (held.get(b) ?? 0) - (held.get(a) ?? 0) || a.localeCompare(b));
}

// ---------- What Esc closes ----------

/** The filters that narrow the inbox. "Show all" isn't one: it's how you like the whole of it. */
const LAYERS = ["repo", "queue", "priority", "hideBots", "q"] as const;
export type Layer = (typeof LAYERS)[number];

/** The filters now on, in the order they were set: `layers` was that order `before`. A changed one counts as new. */
export function openLayers(layers: Layer[], before: Filters, now: Filters): Layer[] {
  const kept = layers.filter((l) => now[l] && now[l] === before[l]);
  return [...kept, ...LAYERS.filter((l) => now[l] && !kept.includes(l))];
}
