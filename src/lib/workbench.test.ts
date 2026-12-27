import { describe, expect, it } from "vite-plus/test";

import type { StaleBranch } from "./github/branches";
import type { Issue, PullRequest, SecurityAlert, Severity } from "./triage";
import {
  facets,
  groupItems,
  matches,
  openLayers,
  PRIORITIES,
  QUEUE_IDS,
  rankRepos,
  repoHealth,
  workItems,
  type Filters,
  type Layer,
  type WorkInput,
  type WorkItem,
} from "./workbench";

const NOW = Date.parse("2026-09-21T00:00:00Z");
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
const issue = (o: Partial<Issue> = {}): Issue => ({ ...base(o.repo ?? "o/a"), kind: "issue", assignees: [], ...o });
const alert = (severity: Severity, o: Partial<SecurityAlert> = {}): SecurityAlert => {
  const { number, url, createdAt, title, repo } = base(o.repo ?? "o/a");
  return { source: "dependabot", number, url, createdAt, severity, title, detail: "", repo, ...o };
};
const branch = (name: string, reason: StaleBranch["reason"], repo = "o/a") =>
  ({
    repo,
    name,
    url: `https://github.com/${repo}/tree/${name}`,
    committedAt: "2026-08-01T00:00:00Z",
    author: "me",
    reason,
    pr: null,
  }) as unknown as StaleBranch;

const input = (o: Partial<WorkInput> = {}): WorkInput => ({
  viewer: "me",
  review: [],
  mine: [],
  incoming: [],
  assigned: [],
  untriaged: [],
  alerts: [],
  branches: [],
  events: [],
  ...o,
});
const items = (o: Partial<WorkInput>, marks = {}) => workItems(input(o), marks, NOW);
const ids = (list: WorkItem[], queue: string) => list.filter((i) => i.queue === queue).map((i) => i.id);

/** A bit of everything, in two repos. */
const everything = (): Partial<WorkInput> => ({
  review: [pr(), pr({ repo: "o/b", isDraft: true })],
  mine: [pr({ checks: "failing" }), pr({ review: "APPROVED" }), pr({ isDraft: true, repo: "o/b" }), pr({ conflicting: true })],
  incoming: [
    pr({ review: "APPROVED" }),
    pr({ author: "dependabot[bot]", title: "bump left-pad from 1 to 2" }),
    pr({ author: "renovate[bot]", repo: "o/b", checks: "failing" }),
    pr({ repo: "o/b" }),
  ],
  assigned: [issue({ assignees: ["me"] })],
  untriaged: [issue(), issue({ repo: "o/b" })],
  alerts: [alert("critical", { source: "secret-scanning" }), alert("high"), alert("low", { repo: "o/b" }), alert("unknown")],
  branches: [branch("idle", "idle"), branch("done", "merged", "o/b")],
  events: [{ kind: "follow", user: { login: "x", avatarUrl: "", url: "https://github.com/x" }, at: "2026-09-20T00:00:00Z", exact: true }],
});

describe("workItems", () => {
  it("files every item exactly once", () => {
    const given = everything();
    const total = Object.values(given).reduce((s, l) => s + (l as unknown[]).length, 0);
    const list = items(given);
    expect(list).toHaveLength(total);
    expect(new Set(list.map((i) => i.id)).size).toBe(total);
  });

  it("files your PRs by next step, and others' to merge once they're approved and pass", () => {
    const [failing, approved, draft, waiting] = [
      pr({ checks: "failing" }),
      pr({ review: "APPROVED" }),
      pr({ isDraft: true }),
      pr({ checks: "pending" }),
    ];
    const [theirs, pending] = [pr({ review: "APPROVED" }), pr({ review: "APPROVED", checks: "pending" })];
    const list = items({ mine: [draft, waiting, approved, failing], incoming: [theirs, pending] });
    expect(ids(list, "action")).toEqual([failing.url]);
    expect(ids(list, "merge")).toEqual([approved.url, theirs.url]);
    expect(ids(list, "waiting")).toEqual([waiting.url, draft.url]);
    expect(ids(list, "incoming")).toEqual([pending.url]);
  });

  it("keeps only critical alerts as emergencies and loses none", () => {
    const list = items({ alerts: [alert("low"), alert("unknown"), alert("critical"), alert("medium"), alert("high")] });
    expect(ids(list, "emergency")).toHaveLength(1);
    expect(ids(list, "alerts")).toHaveLength(4);
  });

  it("links an alert to the bot PR that bumps exactly its package, in its repo", () => {
    const fix = pr({ author: "dependabot[bot]", title: "chore(deps): bump merge-deep from 3.0.2 to 3.0.3" });
    const others = [
      pr({ author: "dependabot[bot]", title: "bump merge-deep-extra from 1 to 2" }),
      pr({ author: "dependabot[bot]", title: "bump merge-deep from 3.0.2 to 3.0.3", repo: "o/b" }),
      pr({ title: "bump merge-deep from 3.0.2 to 3.0.3" }),
    ];
    const at = (incoming: PullRequest[]) => {
      const found = items({ incoming, alerts: [alert("critical", { detail: "npm/merge-deep" })] }).find((i) => i.kind === "alert");
      return found?.kind === "alert" ? found.fix : undefined;
    };
    expect(at([...others, fix])).toBe(fix);
    expect(at(others)).toBeUndefined();
  });

  it("snoozes until the time is up, and hides triaged issues until something new happens", () => {
    const [review, seen] = [pr(), issue()];
    const lists = { review: [review], untriaged: [seen] };
    const marks = { [review.url]: { kind: "snoozed", until: NOW + 1 }, [seen.url]: { kind: "triaged", at: seen.updatedAt } } as const;
    expect(ids(items(lists, marks), "snoozed")).toEqual([review.url, seen.url]);
    expect(ids(workItems(input(lists), marks, NOW + 2), "snoozed")).toEqual([seen.url]);
    const updated = { ...seen, updatedAt: "2026-09-20T01:00:00Z" };
    expect(ids(items({ untriaged: [updated] }, marks), "intake")).toEqual([seen.url]);
  });
});

describe("filters", () => {
  const snoozed = pr();
  const list = items({ ...everything(), review: [snoozed, pr()] }, { [snoozed.url]: { kind: "snoozed", until: NOW + 1 } });

  it("counts exactly what each choice shows, in every combination", () => {
    const repos = ["o/a", "o/b"];
    for (const repo of [undefined, ...repos])
      for (const queue of [undefined, ...QUEUE_IDS])
        for (const priority of [undefined, ...PRIORITIES])
          for (const q of [undefined, "o/a", "bump left"])
            for (const all of [false, true])
              for (const hideBots of [false, true]) {
                const f: Filters = { repo, queue, priority, q, all, hideBots };
                const shown = (change: Filters) => list.filter((i) => matches(i, { ...f, ...change })).length;
                const { visible, repos: byRepo, allRepos, queues, held } = facets(list, f);
                const groups = groupItems(visible);
                expect(visible).toHaveLength(shown({}));
                expect(groups.reduce((s, g) => s + g.count, 0)).toBe(visible.length);
                for (const g of groups) expect(g.sections.reduce((s, x) => s + x.items.length, 0)).toBe(g.count);
                expect(allRepos).toBe(shown({ repo: undefined }));
                for (const r of repos) expect(byRepo.get(r) ?? 0).toBe(shown({ repo: r }));
                for (const id of QUEUE_IDS) expect(queues.get(id) ?? 0).toBe(shown({ queue: id }));
                expect(held).toBe(queue ? 0 : shown({ all: true }) - visible.length);
              }
  });

  it("keeps activity and snoozed items out of the inbox, even with everything shown", () => {
    const { visible } = facets(list, { all: true });
    expect(visible.filter((i) => i.queue === "activity" || i.queue === "snoozed")).toEqual([]);
  });

  it("searches numbers, repos and authors, every word", () => {
    const one = pr({ number: 4123, author: "sam", repo: "o/b" });
    const found = (q: string) => facets(items({ review: [one, pr()] }), { q }).visible.map((i) => i.id);
    expect(found("#4123 SAM")).toEqual([one.url]);
    expect(found("#4123 riley")).toEqual([]);
  });
});

describe("groupItems", () => {
  it("splits branches and folds bots after people", () => {
    const groups = groupItems(facets(items(everything()), { all: true }).visible);
    const sections = (q: string) => groups.find((g) => g.queue === q)?.sections.map((s) => [s.id, s.items.length, !!s.fold]);
    expect(sections("hygiene")).toEqual([
      ["done", 1, false],
      ["idle", 1, false],
    ]);
    expect(sections("incoming")).toEqual([
      ["people", 1, false],
      ["bots", 2, true],
    ]);
  });

  it("keeps your drafts apart from your open PRs", () => {
    const [draft, open] = [pr({ isDraft: true }), pr()];
    const [group] = groupItems(items({ mine: [draft, open] }));
    expect(group.sections.map((s) => [s.id, s.label, s.items.map((i) => i.id)])).toEqual([
      ["open", undefined, [open.url]],
      ["drafts", "Drafts", [draft.url]],
    ]);
  });
});

describe("repos", () => {
  it("is never good when the alerts weren't checked", () => {
    expect(repoHealth([], undefined, true).state).toBe("good");
    expect(repoHealth([], undefined, false).state).toBe("unknown");
    expect(repoHealth(items({ alerts: [alert("high")] }), undefined, true)).toEqual({ state: "warn", words: "1 high alert" });
    expect(repoHealth(items({ mine: [pr({ checks: "failing" })] }), undefined, true).state).toBe("bad");
  });

  it("ranks by what they hold and keeps the empty ones", () => {
    const list = items({ review: [pr({ repo: "o/b" }), pr({ repo: "o/b" }), pr()] });
    const open = [{ repo: "o/empty" }] as unknown as Parameters<typeof rankRepos>[1];
    expect(rankRepos(list, open)).toEqual(["o/b", "o/a", "o/empty"]);
  });
});

describe("what Esc closes", () => {
  it("goes back through the filters in the order they were set", () => {
    const steps: Filters[] = [{ queue: "review" }, { queue: "review", repo: "acme/api" }, { queue: "review", repo: "acme/api", q: "fix" }];
    let layers: Layer[] = [];
    steps.forEach((now, i) => (layers = openLayers(layers, steps[i - 1] ?? {}, now)));
    expect(layers).toEqual(["queue", "repo", "q"]);
    expect(openLayers(layers, steps[2], steps[1])).toEqual(["queue", "repo"]);
    // Another queue is the last thing opened.
    expect(openLayers(["queue", "repo"], steps[1], { ...steps[1], queue: "merge" })).toEqual(["repo", "queue"]);
  });

  it("leaves a view of the whole inbox alone", () => {
    expect(openLayers([], {}, { all: true })).toEqual([]);
  });
});
