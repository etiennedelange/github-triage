import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { fetchRecentlyUpdated } from "@/edge/refetch";
import { prNextStep, type PullRequest } from "@/lib/triage";

import { fetchDefaultBranches } from "./inbox";

const REFUSED = "Resource not accessible by personal access token";
const pr = (number: number, rollup: unknown) => ({
  __typename: "PullRequest",
  number,
  title: "t",
  url: `https://github.com/me/app/pull/${number}`,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  state: "OPEN",
  author: { login: "me" },
  repository: { nameWithOwner: "me/app", isArchived: false },
  labels: { nodes: [] },
  comments: { totalCount: 0, nodes: [] },
  isDraft: false,
  reviewDecision: "APPROVED",
  mergeable: "MERGEABLE",
  additions: 1,
  deletions: 1,
  commits: { nodes: [{ commit: { statusCheckRollup: rollup } }] },
  reviewRequests: { nodes: [] },
});
const run = (id: number, name: string, status: string, conclusion: string | null) => ({
  id,
  name,
  event: "push",
  status,
  conclusion,
  html_url: "u",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  repository: { full_name: "me/app" },
});

/** GitHub as a fine-grained token sees a private repo: the field is null, with an error for it. */
function github(hidden: number[], { state = {}, runs = {} }: { state?: Record<string, string>; runs?: Record<string, unknown[]> } = {}) {
  const asked: string[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith("/graphql")) {
      if ((init?.body as string).includes("DefaultBranches")) {
        return Response.json({
          data: { b0: { defaultBranchRef: { name: "main", target: { oid: "sha1", statusCheckRollup: null } } } },
          errors: [{ message: REFUSED, path: ["b0", "defaultBranchRef", "target", "statusCheckRollup"] }],
        });
      }
      const none = { issueCount: 0, nodes: [] };
      const nodes = [...hidden.map((n) => pr(n, null)), pr(99, { state: "SUCCESS" }), pr(98, null)];
      const errors = hidden.map((_, i) => ({
        message: REFUSED,
        path: ["mine", "nodes", i, "commits", "nodes", 0, "commit", "statusCheckRollup"],
      }));
      return Response.json({
        data: { requested: none, reviewed: none, mine: { issueCount: nodes.length, nodes }, assigned: none },
        errors,
      });
    }
    asked.push(url);
    const n = url.match(/\/pulls\/(\d+)$/)?.[1];
    if (n) return state[n] ? Response.json({ head: { sha: `sha${n}` }, mergeable_state: state[n] }) : Response.json({}, { status: 403 });
    const sha = new URL(url).searchParams.get("head_sha")!;
    return runs[sha] ? Response.json({ workflow_runs: runs[sha] }) : Response.json({}, { status: 403 });
  }) as typeof globalThis.fetch;
  return { auth: { token: "t", api: "http://github.test", fetch }, asked };
}

describe("checks GitHub won't show to a read-only token", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("keeps the list, and reads them from the runs and from whether it would merge", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { auth } = github([1, 2, 3, 4, 5, 6], {
      state: { 1: "blocked", 2: "unstable", 3: "clean", 4: "unstable", 5: "clean" },
      runs: {
        sha1: [run(1, "CI", "completed", "success"), run(2, "CI", "completed", "failure")],
        sha2: [run(3, "CI", "in_progress", null)],
        sha3: [run(5, "CI", "completed", "success"), run(4, "CI", "completed", "failure")],
        sha4: [run(6, "CI", "completed", "success")],
      },
    });
    const prs = (await fetchRecentlyUpdated(auth, "2026-01-01T00:00:00Z")) as PullRequest[];
    expect(Object.fromEntries(prs.map((p) => [p.number, p.checks]))).toEqual({
      1: "failing", // its last run failed
      2: "pending",
      3: "passing", // rerun since, and GitHub would merge it
      4: "unknown", // the runs passed, but something else didn't
      5: "passing", // no access to Actions
      6: "unknown", // no access to either
      98: "none",
      99: "passing",
    });
    const step = (n: number) => prNextStep(prs.find((p) => p.number === n)!);
    expect([step(4), step(6), step(3)]).toEqual(["wait", "wait", "merge"]);
  });

  it("asks nothing more when none are hidden", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { auth, asked } = github([]);
    await fetchRecentlyUpdated(auth, "2026-01-01T00:00:00Z");
    expect(asked).toEqual([]);
  });

  it("finds a failing default branch", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { auth } = github([], { runs: { sha1: [run(1, "CI", "completed", "failure")] } });
    expect(await fetchDefaultBranches(auth, ["me/app"])).toEqual(new Map([["me/app", { name: "main", checks: "failing" }]]));
  });
});
