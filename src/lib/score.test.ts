import { describe, expect, it } from "vite-plus/test";

import {
  changes,
  gainsOf,
  logScore,
  rating,
  readingAt,
  scoreOf,
  whyWords,
  type Counts,
  type Reading,
  type ScoreLog,
  moodOf,
} from "./score";
import type { WorkItem } from "./workbench";

const NOW = Date.parse("2026-09-21T12:00:00Z");
const DAY = 86_400_000;
const alert = (severity: string) => ({ kind: "alert", home: "emergency", repo: "o/a", alert: { severity } }) as unknown as WorkItem;
const pr = (home: string, o: object = {}, bot = false) =>
  ({
    kind: "pr",
    home,
    bot,
    repo: "o/a",
    pr: { isDraft: false, review: null, conflicting: false, checks: "passing", updatedAt: "2026-09-21T00:00:00Z", ...o },
  }) as unknown as WorkItem;
const branch = { kind: "branch", home: "hygiene", repo: "o/b" } as unknown as WorkItem;
const failingMain = { repo: "o/a", branch: { name: "main", checks: "failing" as const }, unlisted: { prs: 0, issues: 0 } };
const value = (...args: Parameters<typeof scoreOf>) => scoreOf(args[0], args[1], args[2], NOW).value;

describe("scoreOf", () => {
  it("is 100 only with nothing open", () => {
    expect(scoreOf([], [], {}, NOW)).toEqual({ value: 100, counts: {} });
    expect(value([branch])).toBe(99.5);
    expect(value([], [], { assigned: 1 })).toBe(99);
  });

  it("doesn't count issues nobody has started on", () => {
    const issue = (home: string) => ({ kind: "issue", home, repo: "o/a" }) as unknown as WorkItem;
    const items = [issue("intake"), issue("assigned")];
    const score = scoreOf(items, [], {}, NOW);
    expect(score).toEqual({ value: 99, counts: { assigned: { "o/a": 1 } } });
    expect(gainsOf(score, items, [], NOW).map((g) => g.item)).toEqual([items[1]]);
  });

  it("costs nothing to open a PR, until it's left behind", () => {
    expect(value([pr("waiting"), pr("waiting", { isDraft: true })])).toBe(100);
    expect(value([pr("waiting", { updatedAt: "2026-08-01T00:00:00Z" })])).toBeLessThan(100);
  });

  it("isn't good with one critical alert or a failing default branch", () => {
    expect(rating(value([alert("critical")])).word).toBe("Needs work");
    const main = scoreOf([], [failingMain], {}, NOW);
    expect(rating(main.value).word).toBe("Needs work");
    expect(main.counts).toEqual({ main: { "o/a": 1 } });
  });

  it("goes up when something is fixed, however much there is", () => {
    const many = Array.from({ length: 40 }, () => alert("high"));
    expect(value([...many, alert("critical")])).toBeLessThan(value(many));
    // One merged PR shows with the score as low as 35.
    const some = many.slice(0, 23);
    expect(value([...some, pr("merge")])).toBeLessThan(value(some));
  });

  it("doesn't let leftover branches outweigh a critical alert", () => {
    expect(value(Array.from({ length: 500 }, () => branch))).toBeGreaterThan(value([alert("critical")]));
  });

  it("ignores snoozing", () => {
    const item = pr("action", { checks: "failing" });
    expect(value([{ ...item, queue: "snoozed" }])).toBe(value([item]));
  });

  it("says what would lift it most, a failing default branch included", () => {
    const items = [branch, alert("high"), alert("critical")];
    const score = scoreOf(items, [failingMain], {}, NOW);
    const gains = gainsOf(score, items, [failingMain], NOW);
    expect(gains.map((g) => g.item ?? g.repo)).toEqual([items[2], failingMain, items[1], branch]);
    expect(gains[0].by).toBeCloseTo(value([branch, alert("high")], [failingMain]) - score.value, 5);
  });
});

describe("history", () => {
  const at = (v: number, counts: Counts = {}) => ({ value: v, counts });
  const start: ScoreLog = { readings: [{ at: NOW, value: 50 }], counts: { high: { "o/a": 2 }, merge: { "o/a": 1 } } };

  it("keeps only changes, with what caused them", () => {
    expect(logScore(start, at(50), NOW + 1)).toBe(start);
    const next = logScore(start, at(53, { high: { "o/a": 1 }, merge: { "o/b": 1 }, bots: { "": 1 } }), NOW + 1);
    const [change] = changes(next.readings);
    expect(change).toMatchObject({ at: NOW + 1, value: 53, from: 50, by: 3 });
    expect(change.why).toEqual([
      { id: "high", by: -1, repo: "o/a" },
      { id: "bots", by: 1, repo: undefined },
    ]);
    expect(whyWords(change)).toBe("1 high alert cleared in o/a, 1 new bot PR");
    expect(whyWords({ by: 3, why: [change.why![0], { id: "merge", by: -1, repo: "o/a" }] })).toBe(
      "1 high alert cleared, 1 fewer PR ready to merge in o/a",
    );
    expect(whyWords({ ...change, by: -3 })).toBe("1 new bot PR, 1 high alert cleared in o/a");
  });

  it("reads old unassigned issues, without calling them cleared now they don't count", () => {
    const old: ScoreLog = { readings: [{ at: NOW, value: 50 }], counts: { intake: { "o/a": 18 }, high: { "o/a": 1 } } };
    expect(changes(logScore(old, at(60), NOW + 1).readings)[0].why).toEqual([{ id: "high", by: -1, repo: "o/a" }]);
    expect(whyWords({ by: 1, why: [{ id: "intake", by: -2 }] })).toBe("2 unassigned issues cleared");
  });

  it("starts keeping causes for a log from before there were any", () => {
    const old: ScoreLog = { readings: [{ at: NOW, value: 50 }] };
    expect(logScore(old, at(50, { low: { "o/a": 1 } }), NOW + 1)).toEqual({ ...old, counts: { low: { "o/a": 1 } } });
    const change = changes(logScore(old, at(60), NOW + 1).readings)[0];
    expect(whyWords(change)).toBe("Cause not recorded");
  });

  it("thins to one a day after a week, with the day's causes, and forgets after 90 days", () => {
    const old = (days: number, v: number, by = 1): Reading => ({ at: NOW - days * DAY, value: v, why: [{ id: "high", by, repo: "o/a" }] });
    const readings = [old(120, 1), old(20.2, 2), old(20.1, 3, 2), old(20, 4), old(19, 5), old(2.1, 6), old(2, 7)];
    const next = logScore({ readings, counts: {} }, at(8), NOW).readings;
    expect(next.map((r) => r.value)).toEqual([4, 5, 6, 7, 8]);
    expect(next[0].why).toEqual([{ id: "high", by: 4, repo: "o/a" }]);
  });

  it("leaves out a day that ended where it started", () => {
    const old = (days: number, v: number, by: number): Reading => ({ at: NOW - days * DAY, value: v, why: [{ id: "checks", by }] });
    const readings = [old(12, 50, -1), old(10.2, 46, 1), old(10.1, 50, -1), old(9, 53, -1)];
    const next = logScore({ readings, counts: {} }, at(55), NOW).readings;
    expect(next.map((r) => r.value)).toEqual([50, 50, 53, 55]);
    expect(changes(next).map((c) => c.by)).toEqual([2, 3]);
  });

  it("reads what the score was, or the first one it has", () => {
    const log = [
      { at: 10, value: 1 },
      { at: 20, value: 2 },
    ];
    expect([5, 10, 19, 25].map((at) => readingAt(log, at)?.value)).toEqual([1, 1, 1, 2]);
    expect(readingAt([], 5)).toBeUndefined();
  });
});

describe("moodOf", () => {
  it("drifts from red through amber to green, without a step at the ratings", () => {
    const mood = (value: number) =>
      moodOf(value)
        .match(/--(\w+)\) (\d+)%/)!
        .slice(1);
    expect([0, 30, 45, 60, 75, 100].map(mood)).toEqual([
      ["amber", "0"],
      ["amber", "0"],
      ["amber", "50"],
      ["emerald", "0"],
      ["emerald", "50"],
      ["emerald", "100"],
    ]);
  });
});
