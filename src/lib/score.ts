// One number for how everything is doing, from 100 (nothing open) down. Worked out from the items
// already on screen, so it costs GitHub nothing; the Hub only keeps what it was. Pure, for the tests.

import type { RepoOpen } from "./github/inbox";
import { isStale, prNextStep, type InboxSection } from "./triage";
import type { QueueId, Tone, WorkItem } from "./workbench";

/**
 * What each open thing weighs. A total of 100 halves the score. The two worst weigh enough that
 * one of them alone keeps it out of "Good". `most`: small things can't add up to a big one.
 */
const CAUSES = {
  critical: { one: "critical alert", many: "critical alerts", queue: "emergency", weight: 35 },
  main: { one: "default branch failing", many: "default branches failing", queue: undefined, weight: 35 },
  high: { one: "high alert", many: "high alerts", queue: "alerts", weight: 8 },
  checks: { one: "PR of yours with failing checks", many: "PRs of yours with failing checks", queue: "action", weight: 8 },
  conflicts: { one: "PR of yours with conflicts", many: "PRs of yours with conflicts", queue: "action", weight: 5 },
  changes: { one: "PR of yours with changes requested", many: "PRs of yours with changes requested", queue: "action", weight: 5 },
  medium: { one: "medium alert", many: "medium alerts", queue: "alerts", weight: 3 },
  review: { one: "PR waiting for your review", many: "PRs waiting for your review", queue: "review", weight: 3 },
  stale: { one: "stale PR of yours", many: "stale PRs of yours", queue: "waiting", weight: 2 },
  incoming: { one: "incoming PR", many: "incoming PRs", queue: "incoming", weight: 2 },
  low: { one: "lower alert", many: "lower alerts", queue: "alerts", weight: 1 },
  bots: { one: "bot PR", many: "bot PRs", queue: "incoming", weight: 1 },
  merge: { one: "PR ready to merge", many: "PRs ready to merge", queue: "merge", weight: 1 },
  intake: { one: "unassigned issue", many: "unassigned issues", queue: "intake", weight: 1 },
  assigned: { one: "issue assigned to you", many: "issues assigned to you", queue: "assigned", weight: 1 },
  branches: { one: "leftover branch", many: "leftover branches", queue: "hygiene", weight: 0.5, most: 15 },
} as const satisfies Record<string, { one: string; many: string; queue?: QueueId; weight: number; most?: number }>;
type CauseId = keyof typeof CAUSES;

export type Cause = {
  id: CauseId;
  count: number;
  label: string;
  /** Points it takes off. All of them add up to what's missing from 100. */
  lost: number;
  queue?: QueueId;
  /** For a failing default branch, which no queue holds. */
  repo?: string;
};
export type Score = { value: number; causes: Cause[] };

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
      return item.home === "assigned" ? "assigned" : "intake";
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
  unlisted: Partial<Record<InboxSection, number>> = {},
  now = Date.now(),
): Score {
  const failing = repos.filter((r) => r.branch?.checks === "failing");
  const counts = new Map<CauseId, number>([
    ["main", failing.length],
    ["review", unlisted.review ?? 0],
    ["bots", unlisted.incoming ?? 0],
    ["intake", unlisted.untriaged ?? 0],
    ["assigned", unlisted.assigned ?? 0],
  ]);
  for (const item of items) {
    const id = causeOf(item, now);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const loads = (Object.keys(CAUSES) as CauseId[]).flatMap((id) => {
    const count = counts.get(id) ?? 0;
    const spec: { weight: number; most?: number } = CAUSES[id];
    return count > 0 ? [{ id, count, load: Math.min(count * spec.weight, spec.most ?? Infinity) }] : [];
  });
  const total = loads.reduce((sum, l) => sum + l.load, 0);
  // Each thing takes less off the further down it is, so there's no floor where fixing one stops helping.
  // 100 means nothing at all.
  const value = total ? Math.min(99.9, tenth(10_000 / (100 + total))) : 100;

  // Tenths of a point that add up exactly: round down, then give the rest to the largest remainders.
  const tenths = Math.round((100 - value) * 10);
  const shares = loads.map((l) => ({ ...l, exact: (tenths * l.load) / total }));
  const spare = tenths - shares.reduce((sum, s) => sum + Math.floor(s.exact), 0);
  const rounded = new Set(
    shares
      .toSorted((a, b) => (b.exact % 1) - (a.exact % 1))
      .slice(0, spare)
      .map((s) => s.id),
  );
  const causes = shares
    .toSorted((a, b) => b.load - a.load)
    .map(({ id, count, exact }): Cause => {
      const { one, many, queue } = CAUSES[id];
      return {
        id,
        count,
        label: count === 1 ? one : many,
        lost: (Math.floor(exact) + (rounded.has(id) ? 1 : 0)) / 10,
        queue,
        repo: id === "main" ? failing[0].repo : undefined,
      };
    });
  return { value, causes };
}

export function rating(value: number): { word: string; tone: Tone } {
  if (value >= 90) return { word: "Excellent", tone: "emerald" };
  if (value >= 75) return { word: "Good", tone: "emerald" };
  if (value >= 50) return { word: "Needs work", tone: "amber" };
  return { word: "In trouble", tone: "crimson" };
}

// ---------- Over time ----------

/** What the score became, and when (epoch ms). It holds until the next one. */
export type Reading = { at: number; value: number };

const DAY = 86_400_000;
export const SCORE_DAYS = 90;
const EVERY_CHANGE_DAYS = 7;

/** Adds a reading if the score moved. Every change is kept for a week, then the last of each day for 90. */
export function logScore(log: Reading[], value: number, now: number): Reading[] {
  if (log.at(-1)?.value === value) return log;
  const all = [...log, { at: now, value }];
  return all.filter((r, i) => {
    if (now - r.at < EVERY_CHANGE_DAYS * DAY || i === all.length - 1) return true;
    const next = all[i + 1];
    return now - r.at < SCORE_DAYS * DAY && Math.floor(next.at / DAY) !== Math.floor(r.at / DAY);
  });
}

/** What the score was a while ago; the first reading if tracking started later. */
export function readingAt(log: Reading[], at: number): Reading | undefined {
  return log.findLast((r) => r.at <= at) ?? log[0];
}

/** How far it moved between two scores. */
export const moved = (from: number, to: number) => tenth(to - from);

export type Change = Reading & { by: number };
/** Each move, newest first. */
export const changes = (log: Reading[]): Change[] =>
  log.flatMap((r, i) => (i ? [{ ...r, by: moved(log[i - 1].value, r.value) }] : [])).toReversed();

/** "+3" or "−3", with a real minus. */
export const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);
