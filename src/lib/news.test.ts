import { describe, expect, it } from "vite-plus/test";

import { compare, NOTHING_SEEN, withCleared, type Lists } from "./news";
import type { Issue, PullRequest, SecurityAlert } from "./triage";
import { workItems, type WorkInput, type WorkItem } from "./workbench";

const base = (n: number, updatedAt = `2026-09-${10 + n}T00:00:00Z`) => ({
  number: n,
  title: `t${n}`,
  url: `u/${n}`,
  createdAt: "2026-09-01T00:00:00Z",
  updatedAt,
  author: "riley",
  repo: "o/a",
  labels: [],
  comments: 0,
  latestComment: undefined,
  claude: undefined,
  open: true,
});
const pr = (n: number, o: Partial<PullRequest> = {}): PullRequest => ({
  ...base(n),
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
const issue = (n: number, o: Partial<Issue> = {}): Issue => ({ ...base(n), kind: "issue", assignees: [], ...o });
const alert = (n: number): SecurityAlert => ({ ...base(n), source: "dependabot", severity: "high", detail: "" });

const items = (o: Partial<WorkInput>): WorkItem[] =>
  workItems({ viewer: "me", review: [], mine: [], incoming: [], assigned: [], untriaged: [], alerts: [], branches: [], events: [], ...o });
const ready: Lists["ready"] = new Set(["pr", "issue", "alert"]);
/** What the steps after the first bring, as "kind id". */
const play = (steps: Partial<WorkInput>[], o: Partial<Lists> = {}) => {
  let seen = compare(NOTHING_SEEN, { items: items(steps[0]), ready }).seen;
  return steps.slice(1).map((step) => {
    const out = compare(seen, { items: items(step), ready, ...o });
    seen = out.seen;
    return out.changes.map((c) => `${c.kind} ${c.item.id}`);
  });
};

describe("compare", () => {
  it("takes the first look as read, each list when it comes in", () => {
    const first = compare(NOTHING_SEEN, { items: items({ mine: [pr(1)] }), ready: new Set(["pr"]) });
    expect(first.changes).toEqual([]);
    const second = compare(first.seen, { items: items({ mine: [pr(1)], alerts: [alert(2)] }), ready });
    expect(second.changes).toEqual([]);
    expect(compare(second.seen, { items: items({ mine: [pr(1)], alerts: [alert(2), alert(3)] }), ready }).changes).toHaveLength(1);
  });

  it("says what went, then what changed, then what came", () => {
    const before = { mine: [pr(1), pr(2)], untriaged: [issue(3)] };
    const after = { mine: [pr(1, { checks: "failing" })], untriaged: [issue(3), issue(4)] };
    expect(play([before, after])).toEqual([["cleared u/2", "changed u/1", "new u/4"]]);
  });

  it("lets a comment, a label or a new age pass", () => {
    const touched = pr(1, { comments: 9, updatedAt: "2026-09-30T00:00:00Z", labels: [{ name: "bug", color: "f00" }] });
    expect(play([{ mine: [pr(1)] }, { mine: [touched] }])).toEqual([[]]);
  });

  it("speaks up when checks end otherwise than before, not each time they run", () => {
    const at = (checks: PullRequest["checks"]) => ({ mine: [pr(1, { checks })] });
    expect(play([at("passing"), at("pending"), at("passing"), at("pending"), at("failing")])).toEqual([[], [], [], ["changed u/1"]]);
  });

  it("notices that it now waits for you", () => {
    const asked = pr(1, { checks: "pending" });
    expect(play([{ incoming: [asked] }, { review: [asked] }])).toEqual([["changed u/1"]]);
  });

  it("keeps quiet about what you did", () => {
    expect(play([{ mine: [pr(1)] }, {}], { quiet: (id) => id === "u/1" })).toEqual([[]]);
  });

  it("keeps what couldn't be read, so it's neither cleared nor new again", () => {
    const unread = () => true;
    const { seen } = compare(NOTHING_SEEN, { items: items({ alerts: [alert(1)] }), ready });
    const gap = compare(seen, { items: [], ready, unread });
    expect(gap.changes).toEqual([]);
    expect(compare(gap.seen, { items: items({ alerts: [alert(1)] }), ready }).changes).toEqual([]);
  });

  it("isn't fooled by the end of a list that was cut off", () => {
    const capped: Lists["capped"] = new Set(["intake"]);
    // 5 is really new and pushes 1 off the end; once 4 closes, 1 slides back.
    const steps = [
      [4, 3, 1],
      [5, 4, 3],
      [5, 3, 1],
    ].map((ns) => ({ untriaged: ns.map((n) => issue(n)) }));
    expect(play(steps, { capped })).toEqual([["new u/5"], ["cleared u/4"]]);
  });
});

describe("withCleared", () => {
  it("puts a leaving item back where it stood", () => {
    const [a, b, c, d] = items({ untriaged: [issue(1), issue(2), issue(3), issue(4)] });
    const ids = (visible: WorkItem[], cleared: { item: WorkItem; after?: string }[]) => withCleared(visible, cleared).map((i) => i.id);
    expect(ids([b, d], [{ item: a }, { item: c, after: b.id }])).toEqual(["u/1", "u/2", "u/3", "u/4"]);
    expect(
      ids(
        [a, d],
        [
          { item: b, after: a.id },
          { item: c, after: b.id },
        ],
      ),
    ).toEqual(["u/1", "u/2", "u/3", "u/4"]);
    expect(ids([], [{ item: a }])).toEqual(["u/1"]);
  });
});
