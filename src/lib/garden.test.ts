import { describe, expect, it } from "vite-plus/test";

import type { ClaudeRun } from "./claude";
import { BED_CAP, gardenFor, plantsFor, sizeOf, URGENCY, type GardenInput } from "./garden";
import type { StaleBranch } from "./github/branches";
import { issueNode, pullRequestNode, type Issue, type PullRequest, type SecurityAlert } from "./triage";

const NOW = Date.parse("2026-09-21T00:00:00Z");
let n = 0;

function pr(
  o: Partial<{
    repo: string;
    author: string;
    draft: boolean;
    review: string | null;
    conflict: boolean;
    checks: string;
    size: number;
    createdAt: string;
    updatedAt: string;
  }> = {},
): PullRequest {
  const number = ++n;
  const repo = o.repo ?? "me/app";
  return pullRequestNode.parse({
    __typename: "PullRequest",
    number,
    title: `PR ${number}`,
    url: `https://github.com/${repo}/pull/${number}`,
    createdAt: o.createdAt ?? `2026-09-${String(10 + (number % 10)).padStart(2, "0")}T00:00:00Z`,
    updatedAt: o.updatedAt ?? "2026-09-20T00:00:00Z",
    state: "OPEN",
    author: { login: o.author ?? "me" },
    repository: { nameWithOwner: repo, isArchived: false },
    reviewRequests: { nodes: [] },
    labels: { nodes: [] },
    comments: { totalCount: 0 },
    isDraft: o.draft ?? false,
    reviewDecision: o.review ?? null,
    mergeable: o.conflict ? "CONFLICTING" : "MERGEABLE",
    additions: o.size ?? 10,
    deletions: 0,
    commits: { nodes: [{ commit: { statusCheckRollup: { state: o.checks ?? "SUCCESS" } } }] },
  });
}

function issue(o: Partial<{ repo: string; assignees: string[]; createdAt: string }> = {}): Issue {
  const number = ++n;
  const repo = o.repo ?? "me/app";
  return issueNode.parse({
    __typename: "Issue",
    number,
    title: `Issue ${number}`,
    url: `https://github.com/${repo}/issues/${number}`,
    createdAt: o.createdAt ?? "2026-09-15T00:00:00Z",
    updatedAt: "2026-09-20T00:00:00Z",
    state: "OPEN",
    author: { login: "someone" },
    repository: { nameWithOwner: repo, isArchived: false },
    labels: { nodes: [] },
    comments: { totalCount: 0 },
    assignees: { nodes: (o.assignees ?? []).map((login) => ({ login })) },
  });
}

function alert(severity: SecurityAlert["severity"], repo = "me/app"): SecurityAlert {
  const number = ++n;
  return {
    source: "dependabot",
    number,
    url: `https://github.com/${repo}/security/dependabot/${number}`,
    createdAt: "2026-09-18T00:00:00Z",
    severity,
    title: `Alert ${number}`,
    detail: "npm/x",
    repo,
  };
}

const empty: GardenInput = {
  review: [],
  mine: [],
  incoming: [],
  assigned: [],
  untriaged: [],
  now: NOW,
};
const kinds = (input: Partial<GardenInput>) => plantsFor({ ...empty, ...input }).map((p) => [p.kind, p.tone, p.urgency ?? null]);

describe("what grows", () => {
  it("draws every state in the plan's table", () => {
    expect(kinds({ review: [pr()] })).toEqual([["bud", "needs", "reviews"]]);
    expect(kinds({ mine: [pr({ checks: "FAILURE" })] })).toEqual([["wilt", "danger", "failing"]]);
    expect(kinds({ mine: [pr({ conflict: true })] })).toEqual([["vines", "needs", "conflicts"]]);
    expect(kinds({ mine: [pr({ review: "CHANGES_REQUESTED" })] })).toEqual([["stake", "needs", "changes"]]);
    expect(kinds({ mine: [pr({ review: "APPROVED" })] })).toEqual([["fruit", "needs", "merge"]]);
    expect(kinds({ mine: [pr()] })).toEqual([["stem", "calm", null]]);
    expect(kinds({ mine: [pr({ draft: true })] })).toEqual([["seedling", "calm", null]]);
    expect(kinds({ incoming: [pr({ author: "rlin" })] })).toEqual([["tagged", "calm", null]]);
    expect(kinds({ incoming: [pr({ author: "dependabot[bot]" })] })).toEqual([["bee", "calm", null]]);
    expect(kinds({ assigned: [issue({ assignees: ["me"] })] })).toEqual([["weedmine", "needs", "assigned"]]);
    expect(kinds({ untriaged: [issue()] })).toEqual([["weed", "calm", null]]);
    expect(kinds({ alerts: [alert("critical"), alert("high"), alert("medium"), alert("low")] })).toEqual([
      ["beetle", "danger", "critical"],
      ["beetlehigh", "needs", "high"],
      ["aphids", "calm", null],
      ["aphids", "calm", null],
    ]);
  });

  it("rakes a repo's stale branches into one patch of dry stalks", () => {
    const b = (name: string, reason: StaleBranch["reason"]): StaleBranch => ({
      repo: "me/app",
      name,
      url: "u",
      reason,
      committedAt: "2026-08-01T00:00:00Z",
      author: "me",
    });
    const [p] = plantsFor({ ...empty, branches: [b("a", "merged"), b("b", "idle")] });
    expect(p.kind).toBe("stalks");
    expect(p.detail).toBe("2 stale branches, 1 safe to delete");
  });

  it("lets birds visit for a day, and not for follows", () => {
    const user = { login: "rlin", avatarUrl: "", url: "https://github.com/rlin" };
    const plants = plantsFor({
      ...empty,
      activity: [
        { kind: "star", at: "2026-09-20T12:00:00Z", user, repo: "me/app" },
        { kind: "star", at: "2026-09-10T12:00:00Z", user, repo: "me/old" },
        { kind: "follow", at: "2026-09-20T12:00:00Z", user, exact: true },
      ],
    });
    expect(plants.map((p) => [p.kind, p.repo])).toEqual([["bird", "me/app"]]);
  });

  it("puts the gardener beside the issue Claude is working on", () => {
    const i = issue({ assignees: ["me"] });
    const run: ClaudeRun = {
      repo: "me/app",
      number: i.number,
      state: "working",
      requestedAt: "2026-09-20T23:00:00Z",
      updatedAt: "2026-09-20T23:10:00Z",
      commentUrl: "c",
    };
    const { beds } = gardenFor({
      ...empty,
      assigned: [i, issue({ assignees: ["me"], createdAt: "2026-09-16T00:00:00Z" })],
      runs: { k: run },
    });
    const order = beds[0].plants.map((p) => p.kind);
    expect(order.indexOf("gardener")).toBe(order.indexOf("weedmine") + 1);
    // Only an issue counts as Claude's: not an alert that shares its number.
    const a = { ...alert("low"), number: i.number };
    const withAlert = plantsFor({ ...empty, alerts: [a], runs: { k: run } });
    expect(withAlert.find((p) => p.kind === "gardener")?.title).toBe(`Claude, on #${i.number}`);
    // Finished or old runs don't draw a gardener.
    expect(plantsFor({ ...empty, assigned: [i], runs: { k: { ...run, state: "pr" } } }).map((p) => p.kind)).toEqual(["weedmine"]);
  });

  it("grows one plant for an item in two sections, as its more urgent self", () => {
    const p = pr({ review: "APPROVED" });
    expect(kinds({ review: [p], mine: [p] })).toEqual([["bud", "needs", "reviews"]]);
  });

  it("dims what's been untouched for 14 days", () => {
    const [p] = plantsFor({
      ...empty,
      untriaged: [{ ...issue(), updatedAt: "2026-09-01T00:00:00Z" }],
    });
    expect(p.stale).toBe(true);
    expect(p.label).toContain("untouched for 14 days");
  });

  it("labels each plant for screen readers with what it is and its state", () => {
    const [p] = plantsFor({ ...empty, mine: [pr({ checks: "FAILURE", repo: "me/notes" })] });
    expect(p.label).toMatch(/^Pull request \d+ in notes, your PR, checks failing: PR \d+$/);
  });

  it("grows bigger pull requests taller, within limits", () => {
    expect(sizeOf({ additions: 0, deletions: 0 })).toBe(0);
    expect(sizeOf({ additions: 40, deletions: 10 })).toBeLessThan(sizeOf({ additions: 900, deletions: 100 }));
    expect(sizeOf({ additions: 1e6, deletions: 0 })).toBe(1);
  });
});

describe("beds", () => {
  it("orders beds by what's most urgent in them, and what to tend first by the same ranking", () => {
    const g = gardenFor({
      ...empty,
      review: [pr({ repo: "me/b" })],
      mine: [pr({ repo: "me/c", review: "APPROVED" })],
      untriaged: [issue({ repo: "me/a" })],
      alerts: [alert("critical", "me/d")],
    });
    expect(g.beds.map((b) => b.repo)).toEqual(["me/d", "me/b", "me/c", "me/a"]);
    expect(g.tend.map((p) => p.urgency)).toEqual(["critical", "reviews", "merge"]);
    expect([...URGENCY]).toEqual(["critical", "failing", "reviews", "changes", "conflicts", "high", "assigned", "merge"]);
  });

  it("caps a bed, keeping every plant that needs you, and counts the rest as a seed packet", () => {
    const calm = Array.from({ length: 20 }, () => issue());
    const urgent = pr({ checks: "FAILURE", createdAt: "2026-09-30T00:00:00Z" });
    const [bed] = gardenFor({ ...empty, untriaged: calm, mine: [urgent] }).beds;
    expect(bed.plants).toHaveLength(BED_CAP);
    expect(bed.more).toBe(21 - BED_CAP);
    expect(bed.plants.some((p) => p.id === urgent.url)).toBe(true);
  });

  it("keeps a plant's place in its bed when another plant changes state", () => {
    const a = pr({ createdAt: "2026-09-01T00:00:00Z" });
    const b = pr({ createdAt: "2026-09-02T00:00:00Z" });
    const c = pr({ createdAt: "2026-09-03T00:00:00Z" });
    const before = gardenFor({ ...empty, mine: [a, b, c] }).beds[0].plants.map((p) => p.id);
    const failing = { ...b, checks: "failing" as const };
    const after = gardenFor({ ...empty, mine: [a, failing, c] }).beds[0].plants.map((p) => p.id);
    expect(after).toEqual(before);
  });

  it("draws one bed, uncapped, for the repo filter", () => {
    const g = gardenFor({
      ...empty,
      untriaged: [...Array.from({ length: 20 }, () => issue()), issue({ repo: "me/other" })],
      repo: "Me/App",
    });
    expect(g.beds.map((b) => [b.repo, b.plants.length, b.more])).toEqual([["me/app", 20, 0]]);
  });

  it("keeps the dry stalks first in their bed, whichever branches come and go", () => {
    const branch = (name: string, committedAt: string) => ({ repo: "me/app", name, committedAt }) as unknown as StaleBranch;
    const g = gardenFor({
      ...empty,
      untriaged: [issue({ createdAt: "2020-01-01T00:00:00Z" })],
      branches: [branch("b", "2026-01-01T00:00:00Z")],
    });
    expect(g.beds[0].plants.map((p) => p.kind)).toEqual(["stalks", "weed"]);
  });

  it("is empty, with nothing to tend, when nothing grows", () => {
    expect(gardenFor(empty)).toEqual({ beds: [], tend: [], plants: 0, ids: new Set() });
  });
});
