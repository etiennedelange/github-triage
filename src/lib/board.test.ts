import { describe, expect, it } from "vite-plus/test";

import {
  allTasks,
  buildBoard,
  filterBoard,
  isQuiet,
  NONE_UNLISTED,
  onlyStat,
  repoHealth,
  repoLoads,
  statCounts,
  type BoardInput,
} from "./board";
import type { Issue, PullRequest, SecurityAlert, Severity } from "./triage";

let n = 0;
const base = (repo: string) => ({
  number: ++n,
  title: `t${n}`,
  url: `https://github.com/${repo}/${n}`,
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt: "2026-09-20T00:00:00Z",
  author: "riley",
  repo,
  labels: [],
  comments: 0,
  latestComment: undefined,
  claude: undefined,
  open: true,
});
const pr = (o: Partial<PullRequest> = {}): PullRequest => ({
  ...base(o.repo ?? "o/a"),
  kind: "pr",
  reviewers: [],
  isDraft: false,
  review: null,
  conflicting: false,
  checks: "passing",
  additions: 1,
  deletions: 1,
  ...o,
});
const issue = (repo = "o/a"): Issue => ({ ...base(repo), kind: "issue", assignees: [] });
const alert = (severity: Severity, source: "dependabot" | "secret-scanning" = "dependabot", repo = "o/a"): SecurityAlert =>
  ({
    source,
    number: ++n,
    url: `https://github.com/${repo}/a/${n}`,
    createdAt: "2026-09-01T00:00:00Z",
    severity,
    title: "a",
    detail: "",
    repo,
  }) as SecurityAlert;

const input = (o: Partial<BoardInput> = {}): BoardInput => ({
  review: [],
  mine: [],
  incoming: [],
  assigned: [],
  untriaged: [],
  alerts: [],
  branches: [],
  ...o,
});

describe("buildBoard", () => {
  it("puts critical and high alerts under secure and keeps every other severity in later", () => {
    const b = buildBoard(input({ alerts: [alert("unknown"), alert("high"), alert("low"), alert("critical", "secret-scanning")] }));
    expect(b.now.secure.map((t) => t.reason)).toEqual(["Critical, leaked secret", "High"]);
    expect(b.later.alerts.map((a) => a.severity)).toEqual(["low", "unknown"]);
  });

  it("files each of your PRs once, by its next step", () => {
    const mine = [
      pr({ isDraft: true }),
      pr(),
      pr({ review: "APPROVED" }),
      pr({ review: "CHANGES_REQUESTED" }),
      pr({ conflicting: true }),
      pr({ checks: "failing" }),
    ];
    const b = buildBoard(input({ mine }));
    expect(b.now.fix.map((t) => t.reason)).toEqual(["Checks are failing", "Has merge conflicts", "Changes requested"]);
    expect(b.now.merge).toHaveLength(1);
    expect(b.later.waiting).toHaveLength(1);
    expect(b.later.drafts).toHaveLength(1);
  });

  it("moves someone else's PR to merge once it's approved and its checks are done", () => {
    const incoming = [
      pr({ review: "APPROVED" }),
      pr({ review: "APPROVED", checks: "none" }),
      pr({ review: "APPROVED", checks: "pending" }),
      pr({ checks: "failing" }),
    ];
    const b = buildBoard(input({ incoming }));
    expect(b.now.merge.map((t) => t.reason)).toEqual(["Approved, checks pass", "Approved, no checks"]);
    expect(b.now.fix).toEqual([]);
    expect(b.later.incoming).toHaveLength(2);
  });

  it("orders everything to do: secure, fix, review, merge, work", () => {
    const b = buildBoard(
      input({
        assigned: [issue()],
        review: [pr()],
        mine: [pr({ review: "APPROVED" }), pr({ checks: "failing" })],
        alerts: [alert("critical")],
      }),
    );
    expect(allTasks(b).map((t) => t.reason)).toEqual([
      "Critical",
      "Checks are failing",
      "From riley",
      "Approved, checks pass",
      "From riley",
    ]);
  });
});

describe("filterBoard and repoLoads", () => {
  const board = buildBoard(
    input({ review: [pr({ repo: "o/b" })], assigned: [issue("o/a"), issue("o/b")], untriaged: [issue("o/a"), issue("o/c")] }),
  );

  it("keeps one repo's items", () => {
    const b = filterBoard(board, "o/a");
    expect(allTasks(b)).toHaveLength(1);
    expect(b.later.untriaged).toHaveLength(1);
  });

  it("ranks repos by what needs you, then by what can wait", () => {
    expect(repoLoads(board)).toEqual([
      { repo: "o/b", now: 2, later: 0, unlisted: NONE_UNLISTED },
      { repo: "o/a", now: 1, later: 1, unlisted: NONE_UNLISTED },
      { repo: "o/c", now: 0, later: 1, unlisted: NONE_UNLISTED },
    ]);
  });

  it("lists every repo of yours, by what's open even if no list holds it, quiet ones last", () => {
    const repos = [
      { repo: "o/quiet", unlisted: NONE_UNLISTED },
      { repo: "o/a", unlisted: NONE_UNLISTED },
      { repo: "o/bots", unlisted: { prs: 7, issues: 0 } },
    ];
    const loads = repoLoads(board, repos);
    expect(loads.map((l) => l.repo)).toEqual(["o/b", "o/a", "o/bots", "o/c", "o/quiet"]);
    expect(loads.filter(isQuiet).map((l) => l.repo)).toEqual(["o/quiet"]);
  });
});

describe("stats and health", () => {
  const board = buildBoard(
    input({ mine: [pr({ checks: "failing", repo: "o/a" }), pr({ conflicting: true, repo: "o/b" })], assigned: [issue("o/c")] }),
  );
  const load = (repo: string, checks: "passing" | "failing" = "passing") => ({
    repo,
    now: 0,
    later: 0,
    unlisted: NONE_UNLISTED,
    branch: { name: "main", checks },
  });

  it("counts by reason, and narrows to one", () => {
    expect([...statCounts(board)]).toEqual([
      ["checks", 1],
      ["conflicts", 1],
      ["work", 1],
    ]);
    const only = onlyStat(board, "conflicts");
    expect(allTasks(only).map((t) => t.repo)).toEqual(["o/b"]);
  });

  it("says what's wrong, worst first, and never calls an unchecked repo good", () => {
    expect(repoHealth(load("o/a", "failing"), board, true)).toEqual({ state: "bad", words: "main is failing, 1 with failing checks" });
    expect(repoHealth(load("o/b"), board, true)).toEqual({ state: "warn", words: "1 with conflicts" });
    expect(repoHealth(load("o/c"), board, true).state).toBe("good");
    expect(repoHealth(load("o/c"), board, false).state).toBe("unknown");
  });
});
