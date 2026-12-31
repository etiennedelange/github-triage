import { describe, expect, it } from "vite-plus/test";

import type { Flag, Recap, RepoRecap } from "./recap";
import { cardSpans, firstRecap, hubView, trace } from "./recap-hub";

const flag: Flag = { level: "danger", title: "x", by: "rule" };
const repo = (name: string, over: Partial<RepoRecap> = {}): RepoRecap => ({
  repo: name,
  commits: 1,
  additions: 0,
  deletions: 0,
  changes: [],
  changesInAll: 1,
  flags: [],
  failures: [],
  alerts: [],
  unread: [],
  ...over,
});
const recap = (over: Partial<Recap>): Recap => ({
  days: 7,
  since: "",
  until: "",
  state: "collecting",
  read: 0,
  total: 0,
  repos: [],
  ...over,
});
const queue = Array.from({ length: 10 }, (_, i) => `a/${i}`);
const words = (r: Recap, size = 12) => hubView(r, queue, size).repos.map((x) => x.words);

describe("firstRecap", () => {
  it("has the first repos being read at once", () => {
    const { recap: r, queue: q } = firstRecap(7, queue);
    expect(hubView(r, q, 4)).toMatchObject({ done: 0, total: 10, what: "read" });
    expect(hubView(r, q, 4).repos.map((x) => x.words)).toEqual(["Reading", "Reading", "Reading", "Waiting"]);
  });

  it("keeps to the repos the Hub can read, in the order it reads them", () => {
    expect(firstRecap(7, ["a/1", "a/2", "a/3"], ["a/3", "a/4", "a/1"]).queue).toEqual(["a/1", "a/3", "a/4"]);
  });

  it("shows an empty board when your repos aren't known", () => {
    const { recap: r, queue: q } = firstRecap(7, []);
    expect(hubView(r, q, 4)).toMatchObject({ repos: [], done: 0, total: 0 });
  });
});

describe("hubView", () => {
  it("shows what was found, what is being read and what waits", () => {
    const r = recap({ read: 2, total: 10, repos: [repo("a/0", { changesInAll: 3, flags: [flag] })] });
    expect(words(r).slice(0, 6)).toEqual(["1 risky, 3 changes", "Nothing new", "Reading", "Reading", "Reading", "Waiting"]);
  });

  it("moves on a page at a time, and stays on the last", () => {
    const names = (read: number) => hubView(recap({ read, total: 10 }), queue, 4).repos.map((x) => x.repo);
    expect(names(3)[0]).toBe("a/0");
    expect(names(4)[0]).toBe("a/4");
    expect(names(10)).toEqual(["a/8", "a/9"]);
  });

  it("then shows only the repos Claude reviews, those it is at first if they don't fit", () => {
    const review = { state: "running", session: "s", startedAt: "" } as const;
    const repos = [repo("a/0", { review: { state: "done", summary: "" } }), repo("a/1"), repo("a/2", { review })];
    const view = (size: number) => hubView(recap({ state: "reviewing", repos }), queue, size);
    expect(view(4)).toMatchObject({
      done: 1,
      total: 2,
      what: "reviewed",
      repos: [{ repo: "a/0" }, { repo: "a/2", words: "Claude is reading" }],
    });
    expect(view(1).repos).toMatchObject([{ repo: "a/2" }]);
  });
});

it("says only what is risky where there is little room", () => {
  const r = recap({ read: 1, total: 1, repos: [repo("a/0", { flags: [flag] })] });
  expect(hubView(r, ["a/0"], 8).repos[0]).toMatchObject({ words: "1 risky, 1 change", short: "1 risky" });
});

it("draws a trace that ends at its pin", () => {
  expect(trace(10, 50, 120, 134, 10)).toBe("M4 10H70Q80 10 87 17L113 43Q120 50 130 50H134");
  expect(trace(10, 10, 120, 134, 10)).toBe("M4 10H134");
});

it("fills every row of cards", () => {
  expect([1, 2, 3, 4, 5, 6, 7].map((n) => cardSpans(n).join(""))).toEqual(["6", "33", "222", "3333", "22233", "222222", "2223333"]);
});
