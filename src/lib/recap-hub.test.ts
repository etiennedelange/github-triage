import { describe, expect, it } from "vite-plus/test";

import type { Flag, Recap, RepoRecap } from "./recap";
import { cardSpans, finished, firstRecap, hubView, places, trace } from "./recap-hub";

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

describe("firstRecap", () => {
  it("has the first repos being read at once", () => {
    const { recap: r, making } = firstRecap(7, queue);
    const view = hubView(r, making);
    expect(view).toMatchObject({ done: 0, total: 10, what: "read" });
    expect(view.repos.slice(0, 4).map((x) => x.words)).toEqual(["Reading", "Reading", "Reading", "Waiting"]);
  });

  it("keeps to the repos the Hub can read, in the order it reads them", () => {
    expect(firstRecap(7, ["a/1", "a/2", "a/3"], ["a/3", "a/4", "a/1"]).making.queue).toEqual(["a/1", "a/3", "a/4"]);
  });

  it("shows an empty board when your repos aren't known", () => {
    const { recap: r, making } = firstRecap(7, []);
    expect(hubView(r, making)).toMatchObject({ repos: [], done: 0, total: 0 });
  });
});

describe("finished", () => {
  const last = { days: 7 as const, queue: ["a/1", "a/2"], reading: ["a/2"], done: ["a/1"] };

  it("counts the last repo, also when nothing is reviewed", () => {
    const r = recap({ state: "done", read: 2, total: 2, repos: [repo("a/2")] });
    const view = hubView(r, finished(r, last));
    expect(view).toMatchObject({ done: 2, total: 2, what: "read" });
    expect(view.repos.map((x) => x.state)).toEqual(["done", "done"]);
  });

  it("leaves what it never got to unread", () => {
    const r = recap({ state: "done", read: 1, total: 2, stopped: "No quota" });
    expect(hubView(r, finished(r, last)).repos.map((x) => x.words)).toEqual(["Nothing new", "Not read"]);
  });
});

describe("hubView", () => {
  it("shows what was found, what is being read and what waits, in whatever order they finish", () => {
    const r = recap({ read: 2, total: 10, repos: [repo("a/2", { changesInAll: 3, flags: [flag] })] });
    const { repos } = hubView(r, { queue, reading: ["a/1", "a/3", "a/4"], done: ["a/2", "a/0"] });
    expect(repos.map((x) => x.repo)).toEqual(queue);
    expect(repos.slice(0, 6).map((x) => x.words)).toEqual([
      "Nothing new",
      "Reading",
      "1 risky, 3 changes",
      "Reading",
      "Reading",
      "Waiting",
    ]);
  });

  it("then has those Claude reviews active, and leaves every repo in place", () => {
    const review = { state: "running", session: "s", startedAt: "" } as const;
    const repos = [repo("a/0", { review: { state: "done", summary: "" } }), repo("a/1"), repo("a/2", { review })];
    const view = hubView(recap({ state: "reviewing", repos }), { queue, reading: [], done: queue.slice(0, 9) });
    expect(view).toMatchObject({ done: 1, total: 2, what: "reviewed" });
    expect(view.repos.map((x) => x.repo)).toEqual(queue);
    expect(view.repos.filter((x) => x.state === "active")).toMatchObject([{ repo: "a/2", words: "Claude is reading" }]);
    expect(view.repos[9].words).toBe("Not read");
  });
});

describe("places", () => {
  it("gives every repo a place of its own, on no more wires than fit", () => {
    for (const n of [0, 1, 2, 3, 7, 12, 35, 36, 50, 200]) {
      const { rows, cols, at } = places(n, 6);
      expect(new Set(at.map((p) => `${p.side} ${p.row} ${p.col}`)).size).toBe(n);
      expect(at.every((p) => p.row < rows && p.col < cols)).toBe(true);
      expect(rows).toBeLessThanOrEqual(6);
    }
  });

  it("grows outwards, not taller", () => {
    expect([12, 35, 50, 200].map((n) => places(n, 6)).map((p) => [p.rows, p.cols])).toEqual([
      [6, 1],
      [6, 3],
      [6, 5],
      [6, 17],
    ]);
  });
});

it("draws a trace that ends at its pin", () => {
  expect(trace(10, 50, 120, 134, 10)).toBe("M4 10H70Q80 10 87 17L113 43Q120 50 130 50H134");
  expect(trace(10, 10, 120, 134, 10)).toBe("M4 10H134");
});

it("fills every row of cards", () => {
  expect([1, 2, 3, 4, 5, 6, 7].map((n) => cardSpans(n).join(""))).toEqual(["6", "33", "222", "3333", "22233", "222222", "2223333"]);
});
