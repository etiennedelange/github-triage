import { describe, expect, it } from "vite-plus/test";

import { changes, logScore, rating, readingAt, scoreOf, type Reading } from "./score";
import type { WorkItem } from "./workbench";

const NOW = Date.parse("2026-09-21T12:00:00Z");
const DAY = 86_400_000;
const alert = (severity: string) => ({ kind: "alert", home: "emergency", alert: { severity } }) as unknown as WorkItem;
const pr = (home: string, o: object = {}, bot = false) =>
  ({
    kind: "pr",
    home,
    bot,
    pr: { isDraft: false, review: null, conflicting: false, checks: "passing", updatedAt: "2026-09-21T00:00:00Z", ...o },
  }) as unknown as WorkItem;
const branch = { kind: "branch", home: "hygiene" } as unknown as WorkItem;
const failingMain = { repo: "o/a", branch: { name: "main", checks: "failing" as const }, unlisted: { prs: 0, issues: 0 } };
const value = (...args: Parameters<typeof scoreOf>) => scoreOf(args[0], args[1], args[2], NOW).value;

describe("scoreOf", () => {
  it("is 100 only with nothing open", () => {
    expect(scoreOf([], [], {}, NOW)).toEqual({ value: 100, causes: [] });
    expect(value([branch])).toBe(99.5);
    expect(value([], [], { untriaged: 1 })).toBe(99);
  });

  it("costs nothing to open a PR, until it's left behind", () => {
    expect(value([pr("waiting"), pr("waiting", { isDraft: true })])).toBe(100);
    expect(value([pr("waiting", { updatedAt: "2026-08-01T00:00:00Z" })])).toBeLessThan(100);
  });

  it("isn't good with one critical alert or a failing default branch", () => {
    expect(rating(value([alert("critical")])).word).toBe("Needs work");
    const main = scoreOf([], [failingMain], {}, NOW);
    expect(rating(main.value).word).toBe("Needs work");
    expect(main.causes[0]).toMatchObject({ id: "main", repo: "o/a" });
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

  it("says where every missing point went, worst first", () => {
    const { value: v, causes } = scoreOf([alert("critical"), alert("high"), pr("incoming", {}, true), branch], [], { assigned: 3 }, NOW);
    expect(causes.reduce((sum, c) => sum + c.lost, 0)).toBeCloseTo(100 - v, 5);
    expect(causes.map((c) => c.id)).toEqual(["critical", "high", "assigned", "bots", "branches"]);
  });
});

describe("history", () => {
  it("keeps only changes", () => {
    const log = logScore([], 50, NOW);
    expect(logScore(log, 50, NOW + 1)).toBe(log);
    expect(changes(logScore(log, 53, NOW + 1))).toEqual([{ at: NOW + 1, value: 53, by: 3 }]);
  });

  it("thins to one a day after a week and forgets after 90 days", () => {
    const old = (days: number, v: number): Reading => ({ at: NOW - days * DAY, value: v });
    const log = [old(120, 1), old(20.2, 2), old(20.1, 3), old(20, 4), old(19, 5), old(2.1, 6), old(2, 7)];
    expect(logScore(log, 8, NOW).map((r) => r.value)).toEqual([4, 5, 6, 7, 8]);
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
