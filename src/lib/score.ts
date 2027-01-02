// One number for how everything is doing, from 100 (nothing open) down. Worked out from the items
// already on screen, so it costs GitHub nothing; the Hub only keeps what it was. Pure, for the tests.

import type { RepoOpen } from "./github/inbox";
import { isStale, prNextStep, type InboxSection } from "./triage";
import type { Tone, WorkItem } from "./workbench";

/**
 * What each open thing weighs. A total of 100 halves the score. The two worst weigh enough that
 * one of them alone keeps it out of "Good". `most`: small things can't add up to a big one.
 * `gone` and `came` say what moved the score, where "1 … cleared" and "1 new …" would read badly.
 */
const CAUSES = {
  critical: { one: "critical alert", many: "critical alerts", weight: 35 },
  main: {
    one: "failing default branch",
    many: "failing default branches",
    weight: 35,
    gone: (n) => (n === 1 ? "Default branch passes again" : `${n} default branches pass again`),
    came: (n) => (n === 1 ? "Default branch fails" : `${n} default branches fail`),
  },
  high: { one: "high alert", many: "high alerts", weight: 8 },
  checks: {
    one: "PR with failing checks",
    many: "PRs with failing checks",
    weight: 8,
    gone: (n) => `Failing checks cleared on ${n} of your PRs`,
    came: (n) => `Checks fail on ${n} of your PRs`,
  },
  conflicts: {
    one: "PR with conflicts",
    many: "PRs with conflicts",
    weight: 5,
    gone: (n) => `Conflicts cleared on ${n} of your PRs`,
    came: (n) => `Conflicts on ${n} of your PRs`,
  },
  changes: {
    one: "PR with changes requested",
    many: "PRs with changes requested",
    weight: 5,
    gone: (n) => `Requested changes cleared on ${n} of your PRs`,
    came: (n) => `Changes requested on ${n} of your PRs`,
  },
  medium: { one: "medium alert", many: "medium alerts", weight: 3 },
  review: { one: "review request", many: "review requests", weight: 3 },
  stale: { one: "stale PR", many: "stale PRs", weight: 2 },
  incoming: { one: "incoming PR", many: "incoming PRs", weight: 2 },
  low: { one: "lower alert", many: "lower alerts", weight: 1 },
  bots: { one: "bot PR", many: "bot PRs", weight: 1 },
  merge: {
    one: "PR ready to merge",
    many: "PRs ready to merge",
    weight: 1,
    gone: (n) => `${n} fewer ${n === 1 ? "PR" : "PRs"} ready to merge`,
  },
  // No longer counted: work nobody has started isn't a problem. Kept so the history can still name it.
  intake: { one: "unassigned issue", many: "unassigned issues", weight: 1 },
  assigned: { one: "issue assigned to you", many: "issues assigned to you", weight: 1 },
  branches: { one: "leftover branch", many: "leftover branches", weight: 0.5, most: 15 },
} satisfies Record<string, CauseSpec>;
type CauseSpec = {
  one: string;
  many: string;
  weight: number;
  most?: number;
  gone?: (n: number) => string;
  came?: (n: number) => string;
};
export type CauseId = keyof typeof CAUSES;
export const CAUSE_IDS = Object.keys(CAUSES) as CauseId[];
const spec = (id: CauseId): CauseSpec => CAUSES[id];

/** How many of each thing are open, per repo. `""`: ones GitHub only counts, so their repo isn't known. */
export type Counts = Partial<Record<CauseId, Record<string, number>>>;
export type Score = { value: number; counts: Counts };

function causeOf(item: WorkItem, now: number): CauseId | undefined {
  // `home`: snoozing something doesn't fix it.
  switch (item.kind) {
    case "alert": {
      const { severity } = item.alert;
      return severity === "critical" || severity === "high" || severity === "medium" ? severity : "low";
    }
    case "branch":
      return "branches";
    case "issue":
      return item.home === "assigned" ? "assigned" : undefined;
    case "pr": {
      if (item.home === "review" || item.home === "merge") return item.home;
      if (item.home === "incoming") return item.bot ? "bots" : "incoming";
      const step = prNextStep(item.pr);
      if (step === "fix-checks") return "checks";
      if (step === "resolve-conflicts") return "conflicts";
      if (step === "address-review") return "changes";
      // Opening a PR, or keeping a draft, isn't a problem until it's left behind.
      return step === "wait" && isStale(item.pr.updatedAt, now) ? "stale" : undefined;
    }
    default:
      return undefined;
  }
}

/** Scores are kept to a tenth, so one merged PR still shows when a lot is open. */
const tenth = (n: number) => Math.round(n * 10) / 10;

/** `unlisted`: how many more GitHub holds than each list does, so closing one of many still counts. */
export function scoreOf(
  items: WorkItem[],
  repos: RepoOpen[] = [],
  unlisted: Partial<Record<Exclude<InboxSection, "untriaged">, number>> = {},
  now = Date.now(),
): Score {
  const counts: Counts = {};
  const add = (id: CauseId, repo: string, n: number) => {
    if (n <= 0) return;
    const of = (counts[id] ??= {});
    of[repo] = (of[repo] ?? 0) + n;
  };
  for (const r of repos) if (r.branch?.checks === "failing") add("main", r.repo, 1);
  add("review", "", unlisted.review ?? 0);
  add("bots", "", unlisted.incoming ?? 0);
  add("assigned", "", unlisted.assigned ?? 0);
  for (const item of items) {
    const id = causeOf(item, now);
    if (id) add(id, item.repo, 1);
  }
  return { value: valueOf(loadOf(counts)), counts };
}

const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
const countOf = (counts: Counts, id: CauseId) => sum(Object.values(counts[id] ?? {}));
const loadFor = (id: CauseId, n: number) => Math.min(n * spec(id).weight, spec(id).most ?? Infinity);
const loadOf = (counts: Counts) => sum(CAUSE_IDS.map((id) => loadFor(id, countOf(counts, id))));
/** Each thing takes less off the further down it is, so there's no floor where fixing one stops helping. 100 means nothing at all. */
const valueOf = (load: number) => (load ? Math.min(99.9, tenth(10_000 / (100 + load))) : 100);

/** The score for what's open, without the items: for the landing page's example. */
export const healthOf = (open: CauseId[]) => valueOf(sum(open.map((id) => spec(id).weight)));

/** Something to clear, and the points that would add. `repo`: its default branch, which no queue holds. */
export type Gain = { by: number } & ({ item: WorkItem; repo?: never } | { repo: RepoOpen; item?: never });

/** What's worth most to clear, best first; equals keep the order they came in. */
export function gainsOf({ value, counts }: Score, items: WorkItem[], repos: RepoOpen[] = [], now = Date.now()): Gain[] {
  const load = loadOf(counts);
  const by = (id: CauseId) => {
    const n = countOf(counts, id);
    return moved(value, valueOf(load - loadFor(id, n) + loadFor(id, n - 1)));
  };
  const all = [
    ...items.flatMap((item) => {
      const id = causeOf(item, now);
      return id ? [{ item, by: by(id) }] : [];
    }),
    ...repos.flatMap((repo) => (repo.branch?.checks === "failing" ? [{ repo, by: by("main") }] : [])),
  ];
  return all.filter((g) => g.by > 0).toSorted((a, b) => b.by - a.by);
}

export function rating(value: number): { word: string; tone: Tone } {
  if (value >= 90) return { word: "Excellent", tone: "emerald" };
  if (value >= 75) return { word: "Good", tone: "emerald" };
  if (value >= 50) return { word: "Needs work", tone: "amber" };
  return { word: "Needs care", tone: "crimson" };
}

/** The colour of the state everything is in, between the three tones: it drifts as things pile up, and never jumps. */
export function moodOf(value: number): string {
  const between = (low: number, high: number) => Math.round(Math.min(1, Math.max(0, (value - low) / (high - low))) * 100);
  return value < 60
    ? `color-mix(in oklab, var(--amber) ${between(30, 60)}%, var(--crimson))`
    : `color-mix(in oklab, var(--emerald) ${between(60, 90)}%, var(--amber))`;
}

// ---------- Over time ----------

/** How many more or fewer of one thing are open. `repo`: when they were all in one. */
export type Why = { id: CauseId; by: number; repo?: string };
/** What the score became, when (epoch ms) and why. It holds until the next one. No `why`: not known. */
export type Reading = {
  at: number;
  value: number;
  why?: Why[];
  /** On screen only: it moved a moment ago, and is kept if it stays there. */
  settling?: true;
};
/** `counts`: what was open at the last reading, to say what the next one changed. */
export type ScoreLog = { readings: Reading[]; counts?: Counts };

const DAY = 86_400_000;
export const SCORE_DAYS = 90;
const EVERY_CHANGE_DAYS = 7;

/** What changed between two counts. The same number in other repos isn't a change: it doesn't move the score. */
export function whyOf(before: Counts, after: Counts): Why[] {
  return CAUSE_IDS.flatMap((id) => {
    const by = countOf(after, id) - countOf(before, id);
    // Counts from when unassigned issues still counted: that they stopped isn't them being cleared.
    if (!by || id === "intake") return [];
    const [was, is] = [before[id] ?? {}, after[id] ?? {}];
    const repos = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter((r) => was[r] !== is[r]);
    return [{ id, by, repo: (repos.length === 1 && repos[0]) || undefined }];
  });
}

/** Two sets of changes in a row, as one. */
function joined(a: Why[] | undefined, b: Why[] | undefined): Why[] | undefined {
  if (!a || !b) return undefined;
  return CAUSE_IDS.flatMap((id) => {
    const parts = [...a, ...b].filter((w) => w.id === id);
    const by = sum(parts.map((w) => w.by));
    return by ? [{ id, by, repo: parts.every((w) => w.repo === parts[0].repo) ? parts[0].repo : undefined }] : [];
  });
}

/** Adds a reading if the score moved. Every change is kept for a week, then the last of each day for 90, with the day's reasons. */
export function logScore(log: ScoreLog, { value, counts }: Score, now: number): ScoreLog {
  const last = log.readings.at(-1);
  // A log from before counts were kept starts keeping them now, so its next change can say why.
  if (last?.value === value) return log.counts ? log : { ...log, counts };
  const all: Reading[] = [...log.readings, { at: now, value, why: last && log.counts ? whyOf(log.counts, counts) : undefined }];
  const readings: Reading[] = [];
  let dropped: Reading[] = [];
  all.forEach((r, i) => {
    const next = all[i + 1];
    if (next && now - r.at >= SCORE_DAYS * DAY) return;
    if (next && now - r.at >= EVERY_CHANGE_DAYS * DAY && Math.floor(next.at / DAY) === Math.floor(r.at / DAY)) {
      dropped.push(r);
      return;
    }
    readings.push(dropped.length ? { ...r, why: [...dropped, r].map((d) => d.why).reduce(joined) } : r);
    dropped = [];
  });
  return { readings, counts };
}

/** What the score was a while ago; the first reading if tracking started later. */
export function readingAt(log: Reading[], at: number): Reading | undefined {
  return log.findLast((r) => r.at <= at) ?? log[0];
}

/** How far it moved between two scores. */
export const moved = (from: number, to: number) => tenth(to - from);

export type Change = Reading & { from: number; by: number };
/** Each move, newest first. A day can end where it started once `logScore` has thinned it: that's no move. */
export const changes = (log: Reading[]): Change[] =>
  log
    .flatMap((r, i) => (i ? [{ ...r, from: log[i - 1].value, by: moved(log[i - 1].value, r.value) }] : []))
    .filter((c) => c.by !== 0)
    .toReversed();

/** What a change was, in words, starting with what moved the score that way most. */
export function whyWords({ by, why, settling }: Pick<Change, "by" | "why" | "settling">): string {
  if (!why?.length) return settling ? "Just now" : "Cause not recorded";
  // More of something open takes points off, so the reasons for a rise are the ones that went down.
  const pull = (w: Why) => -w.by * spec(w.id).weight * Math.sign(by);
  // Said once at the end when it's the same for all.
  const repo = why.every((w) => w.repo === why[0].repo) ? why[0].repo : undefined;
  const words = why
    .toSorted((a, b) => pull(b) - pull(a))
    .map((w) => {
      const { one, many, gone, came } = spec(w.id);
      const n = Math.abs(w.by);
      const what = n === 1 ? one : many;
      const words = w.by < 0 ? (gone?.(n) ?? `${n} ${what} cleared`) : (came?.(n) ?? `${n} new ${what}`);
      return w.repo && !repo ? `${words} in ${w.repo}` : words;
    })
    .map((words, i) => (i ? words[0].toLowerCase() + words.slice(1) : words))
    .join(", ");
  return repo ? `${words} in ${repo}` : words;
}

/** "+3" or "−3", with a real minus. */
export const signed = (n: number) => (n > 0 ? `+${n.toFixed(1)}` : `−${Math.abs(n).toFixed(1)}`);
