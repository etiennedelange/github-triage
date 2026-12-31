// Fictional data for previews, `pnpm demo` and the README screenshots: made-up users, orgs and repos, shaped like
// GitHub's GraphQL and REST responses. Times are relative to now so ages read naturally.
// Names, titles, labels, branches and numbers are short and long on purpose, so a layout that
// only fits short ones shows it here.

import type { Reading, Why } from "@/lib/score";

export const VIEWER = "demo-maintainer-account";
/** Inline, so it needs no server. */
const AVATAR = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="8" fill="#4a5568"/><text x="8" y="11.5" font-family="system-ui" font-size="9" font-weight="600" fill="#fff" text-anchor="middle">D</text></svg>',
)}`;
export const OWNERS = [VIEWER, "acme", "acme-international"];
export const REPOS = ["acme/storefront", "acme/api", "acme-international/design-system-components", `${VIEWER}/dotfiles`];

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const LABELS = {
  bug: { name: "bug", color: "d73a4a" },
  deps: { name: "dependencies", color: "0366d6" },
  feature: { name: "feature", color: "a2eeef" },
  perf: { name: "performance", color: "fbca04" },
  docs: { name: "docs", color: "0075ca" },
  security: { name: "security", color: "b60205" },
  design: { name: "needs: design and accessibility review", color: "5319e7" },
  first: { name: "good first issue", color: "7057ff" },
};
type Label = (typeof LABELS)[keyof typeof LABELS];

type Checks = "SUCCESS" | "FAILURE" | "PENDING" | null;

/** The newest comment on an item; `bot` as GraphQL names it, without "[bot]". */
type Latest = { login: string; bot?: boolean; body: string };

const comments = (url: string, hours: number, count = 0, latest?: Latest) => ({
  totalCount: count,
  nodes: latest
    ? [
        {
          author: { __typename: latest.bot ? "Bot" : "User", login: latest.login },
          url: `${url}#issuecomment-1`,
          createdAt: ago(hours),
          updatedAt: ago(hours),
          bodyText: latest.body,
        },
      ]
    : [],
});

function pr(o: {
  repo: string;
  number: number;
  title: string;
  author: string;
  hours: number;
  checks?: Checks;
  review?: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  conflicting?: boolean;
  draft?: boolean;
  labels?: Label[];
  comments?: number;
  latest?: Latest;
  add?: number;
  del?: number;
  reviewers?: string[];
}) {
  return {
    __typename: "PullRequest",
    number: o.number,
    title: o.title,
    url: `https://github.com/${o.repo}/pull/${o.number}`,
    createdAt: ago(o.hours + 30),
    updatedAt: ago(o.hours),
    state: "OPEN",
    author: { login: o.author },
    repository: { nameWithOwner: o.repo, isArchived: false },
    labels: { nodes: o.labels ?? [] },
    comments: comments(`https://github.com/${o.repo}/pull/${o.number}`, o.hours, o.comments, o.latest),
    isDraft: o.draft ?? false,
    reviewDecision: o.review ?? null,
    mergeable: o.conflicting ? "CONFLICTING" : "MERGEABLE",
    additions: o.add ?? 12,
    deletions: o.del ?? 4,
    commits: { nodes: o.checks === null ? [] : [{ commit: { statusCheckRollup: { state: o.checks ?? "SUCCESS" } } }] },
    reviewRequests: { nodes: (o.reviewers ?? []).map((login) => ({ requestedReviewer: { login } })) },
  };
}

function issue(o: {
  repo: string;
  number: number;
  title: string;
  author: string;
  hours: number;
  assignees?: string[];
  labels?: Label[];
  comments?: number;
  latest?: Latest;
  closed?: boolean;
}) {
  return {
    __typename: "Issue",
    number: o.number,
    title: o.title,
    url: `https://github.com/${o.repo}/issues/${o.number}`,
    createdAt: ago(o.hours + 48),
    updatedAt: ago(o.hours),
    state: o.closed ? "CLOSED" : "OPEN",
    author: { login: o.author },
    repository: { nameWithOwner: o.repo, isArchived: false },
    labels: { nodes: o.labels ?? [] },
    comments: comments(`https://github.com/${o.repo}/issues/${o.number}`, o.hours, o.comments, o.latest),
    assignees: { nodes: (o.assignees ?? []).map((login) => ({ login })) },
  };
}

const search = (nodes: unknown[]) => ({ issueCount: nodes.length, nodes });

export function inbox() {
  return {
    viewer: { login: VIEWER, avatarUrl: AVATAR },
    review: search([
      pr({
        repo: "oss-lab/parser",
        number: 412,
        title: "Stream large files instead of buffering them in memory",
        author: "riley",
        hours: 2,
        add: 184,
        del: 61,
        labels: [LABELS.perf],
        comments: 5,
        reviewers: [VIEWER],
        latest: { login: "riley", body: "Ready for another look." },
      }),
      pr({
        repo: "acme/api",
        number: 233,
        title: "Add rate limiting to public endpoints",
        author: "sam-ortiz",
        hours: 6,
        checks: "PENDING",
        add: 96,
        del: 8,
        labels: [LABELS.security],
        reviewers: [VIEWER],
        comments: 1,
        latest: { login: "claude", bot: true, body: "Reviewing the PR. View job run" },
      }),
    ]),
    mine: search([
      pr({
        repo: "acme/storefront",
        number: 88,
        title: "Checkout: support saved payment methods",
        author: VIEWER,
        hours: 1,
        checks: "FAILURE",
        add: 342,
        del: 57,
        labels: [LABELS.feature],
        comments: 3,
        latest: { login: "cloudflare-workers-and-pages", bot: true, body: "Deployed a preview" },
      }),
      pr({
        repo: "acme-international/design-system-components",
        number: 57,
        title: "Tokens: add a high-contrast theme",
        author: VIEWER,
        hours: 20,
        conflicting: true,
        add: 1284,
        del: 1019,
        labels: [LABELS.design, LABELS.feature],
        comments: 42,
        latest: { login: "codecov", bot: true, body: "Coverage is 91.4%" },
      }),
      pr({
        repo: "acme/storefront",
        number: 91,
        title: "Fix cart total rounding when one order mixes currencies, gift cards and partial refunds from an earlier exchange",
        author: VIEWER,
        hours: 9,
        review: "CHANGES_REQUESTED",
        add: 22,
        del: 9,
        labels: [LABELS.bug, LABELS.design],
        comments: 4,
        latest: { login: "claude", bot: true, body: "No problems found. The build and tests pass." },
      }),
      pr({
        repo: "acme/api",
        number: 229,
        title: "Cache lookups",
        author: VIEWER,
        hours: 4,
        review: "APPROVED",
        add: 48,
        del: 12,
        labels: [LABELS.perf],
        comments: 2,
        latest: { login: "github-actions", bot: true, body: "Bundle size: +0.4 kB" },
      }),
      pr({
        repo: `${VIEWER}/dotfiles`,
        number: 12,
        title: "Switch shell prompt to starship",
        author: VIEWER,
        hours: 120,
        draft: true,
        checks: null,
        add: 30,
        del: 44,
      }),
    ]),
    incoming: search([
      pr({
        repo: "acme/storefront",
        number: 96,
        title: "chore(deps): bump merge-deep from 3.0.2 to 3.0.3",
        author: "dependabot[bot]",
        hours: 29,
        review: "REVIEW_REQUIRED",
        add: 4,
        del: 4,
        labels: [LABELS.deps, LABELS.security],
        comments: 2,
        latest: { login: "socket-security", bot: true, body: "Review the following changes in direct dependencies." },
      }),
      pr({
        repo: "acme/storefront",
        number: 94,
        title: "chore(deps): bump vite from 8.2.0 to 8.3.1",
        author: "dependabot[bot]",
        hours: 3,
        review: "REVIEW_REQUIRED",
        add: 3,
        del: 3,
        labels: [LABELS.deps],
      }),
      pr({
        repo: "acme/api",
        number: 236,
        title: "chore(deps): bump undici from 7.4.0 to 7.4.2",
        author: "dependabot[bot]",
        hours: 5,
        add: 2,
        del: 2,
        labels: [LABELS.deps],
      }),
      pr({
        repo: `${VIEWER}/dotfiles`,
        number: 14,
        title: "chore(deps): bump commander from 14.0.1 to 15.0.0",
        author: "dependabot[bot]",
        hours: 7,
        add: 3,
        del: 3,
        labels: [LABELS.deps],
      }),
      pr({
        repo: "acme/api",
        number: 235,
        title: "Docs: explain pagination cursors",
        author: "morgan-nguyen-contractor",
        hours: 26,
        review: "APPROVED",
        add: 64,
        del: 5,
        labels: [LABELS.docs],
        comments: 2,
      }),
      pr({
        repo: "acme-international/design-system-components",
        number: 60,
        title: "chore(deps): bump @radix-ui/react-tooltip to 1.3.0",
        author: "dependabot[bot]",
        hours: 30,
        checks: "FAILURE",
        add: 2,
        del: 2,
        labels: [LABELS.deps],
        comments: 1,
        latest: { login: "renovate", bot: true, body: "Edited or blocked: this PR needs a rebase." },
      }),
      pr({
        repo: "acme/api",
        number: 190,
        title: "Experimental GraphQL gateway",
        author: "casey-b",
        hours: 24 * 21,
        conflicting: true,
        add: 12408,
        del: 3917,
        comments: 128,
        latest: { login: "acme-release-helper", bot: true, body: "This PR has been quiet for 21 days." },
      }),
    ]),
    assigned: search([
      issue({
        repo: "acme/storefront",
        number: 87,
        title: "Search flickers",
        author: "morgan-nguyen-contractor",
        hours: 5,
        assignees: [VIEWER],
        labels: [LABELS.bug],
        comments: 3,
      }),
      issue({
        repo: "acme/api",
        number: 221,
        title: "Document the webhook retry policy",
        author: "sam-ortiz",
        hours: 50,
        assignees: [VIEWER],
        labels: [LABELS.docs],
      }),
    ]),
    untriaged: search([
      issue({
        repo: "acme/storefront",
        number: 95,
        title: "Product images load slowly on mobile",
        author: "jq",
        hours: 2,
        labels: [LABELS.perf],
        comments: 1,
      }),
      issue({
        repo: "acme-international/design-system-components",
        number: 61,
        title: "Button focus ring is invisible in dark mode, in high contrast mode, and on any surface that uses the brand colour",
        author: "riley",
        hours: 14,
        labels: [LABELS.design, LABELS.first, LABELS.bug],
      }),
      issue({
        repo: "acme/api",
        number: 236,
        title: "Feature request: bulk export endpoint",
        author: "taylor-vandenberg-acme",
        hours: 40,
        labels: [LABELS.feature],
        comments: 6,
      }),
      // Opened while you watch (see EVENTS).
      issue({
        repo: "acme/api",
        number: 237,
        title: "Webhook signatures fail when a delivery is retried",
        author: "jq",
        hours: 1,
        labels: [LABELS.bug],
        closed: true,
      }),
    ]),
  };
}

/**
 * What other people do while you watch, one after the other and then from the start, so live changes can be seen
 * without a GitHub: a round of three each time you open the app, and the next round takes them back.
 */
export const EVENTS: {
  key: string;
  checks?: "SUCCESS" | "FAILURE";
  state?: "OPEN" | "CLOSED" | "MERGED";
  run?: { id: number; conclusion: string };
}[] = [
  { key: "acme/api#233", checks: "FAILURE", run: { id: 902, conclusion: "failure" } },
  { key: "acme/api#237", state: "OPEN" },
  { key: "acme/api#235", state: "MERGED", run: { id: 901, conclusion: "success" } },
  { key: "acme/api#233", checks: "SUCCESS", run: { id: 902, conclusion: "success" } },
  { key: "acme/api#237", state: "CLOSED" },
  { key: "acme/api#235", state: "OPEN" },
];
export const ROUND = 3;

/** GitHub Actions runs, by repo: under way, held, queued and finished. Run 1 is what "Re-run failed checks" finds. */
export function workflowRuns() {
  const run = (
    repo: string,
    id: number,
    name: string,
    on: { branch: string; title?: string },
    minutes: number,
    status: string,
    conclusion: string | null = null,
  ) => ({
    id,
    run_attempt: 1,
    name,
    display_title: on.title ?? name,
    event: on.title ? "pull_request" : "push",
    head_branch: on.branch,
    status,
    conclusion,
    html_url: `https://github.com/${repo}/actions/runs/${id}`,
    created_at: ago(minutes / 60),
    run_started_at: ago(minutes / 60),
    updated_at: ago((conclusion ? minutes - 3 : minutes) / 60),
    repository: { full_name: repo },
  });
  const [storefront, api, design, dotfiles] = REPOS;
  const main = { branch: "main" };
  const old = (repo: string) => run(repo, 1, "CI", { branch: "change-1", title: "An older change" }, 2000, "completed", "failure");
  return [
    run(storefront, 901, "Deploy production", main, 6, "in_progress"),
    run(api, 902, "CI", { branch: "change-233", title: "Add rate limiting to public endpoints" }, 2, "in_progress"),
    run(storefront, 909, "Claude Code Review", { branch: "change-138", title: "Remember the basket between visits" }, 2, "in_progress"),
    run(design, 903, "Release and publish to every registry", { branch: "v4.2.0" }, 14, "waiting"),
    run(storefront, 904, "CI", { branch: "change-141", title: "Checkout: support saved payment methods" }, 0, "queued"),
    run(api, 905, "E2E tests", main, 9, "completed", "failure"),
    run(dotfiles, 906, "Lint", main, 14, "completed", "success"),
    run(storefront, 907, "Claude", main, 20, "completed", "skipped"),
    run(api, 908, "Nightly backup", main, 41, "completed", "success"),
    ...REPOS.map(old),
  ];
}

type JobPlan = { name: string; after?: number; steps: [name: string, seconds: number][]; failsAt?: string; held?: boolean };
const START: JobPlan["steps"] = [
  ["Set up job", 3],
  ["Check out the code", 2],
  ["Install dependencies", 31],
];
/** A step that never ends by itself: the run stays under way until an event finishes it. */
const LONG = 1e6;

/** What the runs that say more than their name do, by run ID. `after`: seconds into the run. */
const JOBS: Record<number, JobPlan[]> = {
  901: [
    { name: "build", steps: [...START, ["Build", 95], ["Upload artifact", 8], ["Post checkout", 1]] },
    {
      name: "deploy",
      after: 142,
      steps: [
        ["Set up job", 3],
        ["Download artifact", 5],
        ["Run database migrations", 64],
        ["Deploy to production", 170],
        ["Smoke test", LONG],
        ["Tell the team", 2],
      ],
    },
  ],
  902: [
    { name: "lint", steps: [...START, ["Lint", 12]] },
    {
      name: "test (node 22)",
      steps: [...START, ["Unit tests", 60], ["Integration tests", LONG], ["Upload coverage", 4]],
      failsAt: "Integration tests",
    },
    { name: "test (node 24)", after: 1, steps: [...START, ["Unit tests", 60], ["Integration tests", LONG], ["Upload coverage", 4]] },
  ],
  // Named by GitHub, not by hand: a reusable workflow, and actions pinned to a hash.
  909: [
    {
      name: "review / review",
      steps: [
        ["Set up job", 2],
        ["Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", 1],
        ["Run anthropics/claude-code-action@bbfaf8e1ff9e4b0c4bf0e4f0e4bd6e6b8e2f1d11", LONG],
        ["Show why the review failed", 1],
        ["Post Run anthropics/claude-code-action@bbfaf8e1ff9e4b0c4bf0e4f0e4bd6e6b8e2f1d11", 1],
        ["Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1", 1],
      ],
    },
  ],
  903: [
    { name: "build", steps: [...START, ["Build", 40]] },
    { name: "publish", after: 80, steps: [], held: true },
  ],
  905: [
    { name: "build", steps: [...START, ["Build", 50]] },
    { name: "e2e", after: 90, steps: [...START, ["Run Playwright tests", 220], ["Upload report", 6]], failsAt: "Run Playwright tests" },
  ],
};

/** The jobs of a run as they stand now, so its steps go by while you watch. */
export function jobsOf(run: ReturnType<typeof workflowRuns>[number]) {
  const over = run.status === "completed";
  const end = over ? Date.parse(run.updated_at) : Date.now();
  const iso = (ms: number) => new Date(ms).toISOString();
  return (JOBS[run.id] ?? []).map((plan, i) => {
    const start = Date.parse(run.run_started_at) + (plan.after ?? 0) * 1000;
    const job = { id: run.id * 10 + i, name: plan.name, html_url: `${run.html_url}/job/${run.id * 10 + i}` };
    const idle = { conclusion: null, started_at: null, completed_at: null };
    if (plan.held) return { ...job, ...idle, status: "waiting", steps: [] };
    let at = start;
    let failed = false;
    const steps = plan.steps.map(([name, seconds]) => {
      const from = Math.min(at, end);
      at += seconds * 1000;
      if (failed) return { name, status: "completed", conclusion: "skipped", started_at: iso(from), completed_at: iso(from) };
      if (from >= end && !over) return { name, status: "queued", ...idle };
      if (at > end && !over) return { name, status: "in_progress", conclusion: null, started_at: iso(from), completed_at: null };
      failed = run.conclusion === "failure" && name === plan.failsAt;
      return {
        name,
        status: "completed",
        conclusion: failed ? "failure" : "success",
        started_at: iso(from),
        completed_at: iso(Math.min(at, end)),
      };
    });
    const done = steps.every((s) => s.status === "completed");
    return {
      ...job,
      status: done ? "completed" : "in_progress",
      conclusion: done ? (failed ? "failure" : "success") : null,
      started_at: iso(start),
      completed_at: done ? iso(Math.min(at, end)) : null,
      steps,
    };
  });
}

/** The overall score over the last month, as the Hub would have kept it. */
export const scores = (): Reading[] =>
  (
    [
      [31 * 24, 22],
      [27 * 24, 20.4, { id: "critical", by: 1, repo: "acme/api" }],
      [24 * 24, 26, { id: "critical", by: -3 }],
      [19 * 24, 28.6, { id: "critical", by: -1, repo: "acme/storefront" }],
      [15 * 24, 26.8, { id: "high", by: 3, repo: "acme/storefront" }],
      [11 * 24, 32.9, { id: "critical", by: -2 }],
      [8 * 24, 38.4, { id: "high", by: -5 }],
      [6 * 24, 44.4, { id: "main", by: -1, repo: `${VIEWER}/dotfiles` }],
      [4 * 24, 38.4, { id: "main", by: 1, repo: "acme/mobile" }],
      [2 * 24 + 5, 44.5, { id: "critical", by: -1, repo: "acme/api" }, { id: "merge", by: -1, repo: "acme/api" }],
      [8, 38.5, { id: "critical", by: 1, repo: "acme/api" }],
    ] satisfies [number, number, ...Why[]][]
  ).map(([hours, value, ...why], i) => ({ at: Date.parse(ago(hours)), value, why: i ? why : undefined }));

export function rateLimit() {
  const reset = Math.floor(Date.now() / 1000) + 2400;
  return { resources: { graphql: { limit: 5000, remaining: 4987, reset }, core: { limit: 5000, remaining: 4912, reset } } };
}

export function userRepos() {
  return REPOS.map((full_name, i) => ({ full_name, archived: false, fork: false, pushed_at: ago(i * 5) }));
}

const dependabot = (repo: string, number: number, summary: string, severity: string, pkg: string, hours: number) => ({
  number,
  state: "open",
  html_url: `https://github.com/${repo}/security/dependabot/${number}`,
  created_at: ago(hours),
  security_advisory: { summary, severity },
  dependency: { package: { name: pkg, ecosystem: "npm" }, manifest_path: "package.json" },
});

/** Per repo and scanner: alerts, or null when the scanner is off (GitHub answers 404). */
export const alerts = (): Record<string, Record<"dependabot" | "code-scanning" | "secret-scanning", unknown[] | null>> => ({
  "acme/storefront": {
    dependabot: [
      dependabot("acme/storefront", 14, "Prototype pollution in deep-merge utility", "critical", "merge-deep", 30),
      dependabot(
        "acme/storefront",
        13,
        "Regular expression denial of service in path matcher",
        "high",
        "@acme-international/path-to-regexp",
        70,
      ),
    ],
    "code-scanning": [
      {
        number: 7,
        state: "open",
        html_url: "https://github.com/acme/storefront/security/code-scanning/7",
        created_at: ago(20),
        rule: { id: "js/xss", description: "Client-side cross-site scripting", severity: "error", security_severity_level: "high" },
        tool: { name: "CodeQL" },
        most_recent_instance: { location: { path: "src/features/search/components/results/highlighted-result.tsx" } },
      },
    ],
    "secret-scanning": [],
  },
  "acme/api": {
    dependabot: [dependabot("acme/api", 31, "Improper certificate validation in HTTP client", "medium", "undici", 100)],
    "code-scanning": [],
    "secret-scanning": [
      {
        number: 2,
        state: "open",
        html_url: "https://github.com/acme/api/security/secret-scanning/2",
        created_at: ago(8),
        secret_type_display_name: "Stripe API Key",
      },
    ],
  },
  "acme-international/design-system-components": {
    dependabot: [dependabot("acme-international/design-system-components", 5, "Information exposure in dev server", "low", "vite", 240)],
    "code-scanning": null,
    "secret-scanning": [],
  },
  [`${VIEWER}/dotfiles`]: { dependabot: [], "code-scanning": null, "secret-scanning": [] },
});

/** Stale branches: `hours` since the last commit; a PR closed an hour after it, if any. */
export function branches() {
  const ref = (name: string, hours: number, pr?: { number: number; state: "OPEN" | "CLOSED" | "MERGED" }, repo = "acme/storefront") => ({
    name,
    target: { committedDate: ago(hours), author: { name: VIEWER, user: { login: VIEWER } } },
    associatedPullRequests: {
      nodes: pr
        ? [{ ...pr, url: `https://github.com/${repo}/pull/${pr.number}`, closedAt: pr.state === "OPEN" ? null : ago(hours - 1) }]
        : [],
    },
  });
  const repo = (nameWithOwner: string, refs: ReturnType<typeof ref>[]) => ({
    id: nameWithOwner,
    nameWithOwner,
    url: `https://github.com/${nameWithOwner}`,
    defaultBranchRef: { name: "main" },
    refs: { totalCount: refs.length + 1, nodes: [ref("main", 2), ...refs] },
  });
  return {
    viewer: {
      repositories: {
        nodes: [
          repo("acme/storefront", [
            ref("feat/PROJ-10423-cart-drawer-with-recommendations-and-saved-items", 30, { number: 412, state: "MERGED" }),
            ref("spike/edge-cache", 24 * 40),
          ]),
          repo("acme/api", [ref("fix/rate-limit-headers", 50, { number: 88, state: "CLOSED" }, "acme/api")]),
          repo(`${VIEWER}/dotfiles`, []),
        ],
      },
    },
  };
}

/** Stars & followers: a few stars and watchers on your own repos, and two followers. */
export function activity() {
  const person = (login: string) => ({ login, avatarUrl: AVATAR, url: `https://github.com/${login}` });
  return {
    viewer: {
      login: VIEWER,
      followers: {
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: null },
        edges: [
          { cursor: "Y3Vyc29yOjE=", node: person("jq") },
          { cursor: "Y3Vyc29yOjI=", node: person("morgan-nguyen-contractor") },
        ],
      },
      repositories: {
        nodes: [
          {
            nameWithOwner: `${VIEWER}/dotfiles`,
            stargazerCount: 3,
            stargazers: {
              edges: [
                { starredAt: ago(5), node: person("riley") },
                { starredAt: ago(30), node: person("sam-ortiz") },
                { starredAt: ago(24 * 6), node: person("alex-k") },
              ],
            },
            watchers: { totalCount: 2, nodes: [person(VIEWER), person("riley")] },
          },
        ],
      },
    },
  };
}

/** Quiet repos that bring the demo to 200, so a long list gets seen too. */
const QUIET_REPOS = [
  "auth",
  "billing",
  "catalog",
  "checkout",
  "email",
  "inventory",
  "media",
  "orders",
  "payments",
  "pricing",
  "reports",
].flatMap((area) =>
  ["admin", "api", "cli", "client", "config", "docs", "events", "gateway", "importer", "infra", "jobs", "metrics", "proxy", "schema"]
    .concat(["sdk", "tests", "worker"])
    .map((part) => `acme/${area}-${part}`),
);

/** Open PRs and issues per repo: a few more than the lists hold, and many repos with nothing open. */
export function repoCounts() {
  const repo = (nameWithOwner: string, prs = 0, issues = 0, state = "SUCCESS") => ({
    nameWithOwner,
    pullRequests: { totalCount: prs },
    issues: { totalCount: issues },
    defaultBranchRef: { name: "main", target: { statusCheckRollup: { state } } },
  });
  return [
    repo("acme/storefront", 9, 4),
    repo("acme/api", 5, 3),
    repo("acme-international/design-system-components", 3, 1),
    repo(`${VIEWER}/dotfiles`, 0, 1),
    repo("acme/billing", 7),
    repo("acme/mobile", 4, 0, "FAILURE"),
    ...[
      "acme/docs",
      "acme/infra",
      "acme/status-page",
      "acme/email-templates",
      `${VIEWER}/notes`,
      `${VIEWER}/advent`,
      `${VIEWER}/website`,
      ...QUIET_REPOS,
    ].map((r) => repo(r)),
  ];
}

// ---------- What the inspector asks for ----------

const BODIES: Record<string, string> = {
  "oss-lab/parser#412": `Files over about 200 MB ran the parser out of memory, because it read them whole before the first token.

## What changes

- Reads 64 KB at a time and keeps only the unfinished token between chunks.
- \`tokens()\` is still an async generator, so **callers don't change**.
- Peak memory on the 1 GB sample is now flat.

## Worth a look

A chunk can end inside a multi-byte character. \`createReadStream\` handles that when it's given an encoding, see the [Node docs](https://nodejs.org/api/stream.html).`,
  "acme/api#233": "Adds a sliding-window limit per API key to every public endpoint. Internal calls are not limited.",
  "acme/storefront#88": "Lets signed-in customers pay with a saved card. The card form only shows if they have none, or ask for it.",
  "acme/storefront#95": `On a mid-range phone over 4G, product images take several seconds to appear. They're served at full desktop size.

### Steps

1. Open any category page on a phone.
2. Scroll down.

### Ideas

- [x] Measure a category page: 11 MB of images
- [ ] Send a \`srcset\` with a 400 px size
- [ ] Load what's below the fold when it's near`,
  "acme-international/design-system-components#61":
    "In dark mode the focus ring on buttons has the same colour as the surface behind it, so you can't see where you are.",
  "acme/api#236":
    "We copy a few thousand orders into our own reports each night, one request per order. An export of a date range would replace that.",
  "acme/storefront#87": "Changing a filter clears the list before the new results arrive, so the page jumps.",
};
export const bodyOf = (key: string) => BODIES[key] ?? "";

type File = { filename: string; status: string; additions: number; deletions: number; patch: string };
const file = (filename: string, patch: string): File => {
  const lines = patch.split("\n");
  return {
    filename,
    status: "modified",
    additions: lines.filter((l) => l.startsWith("+")).length,
    deletions: lines.filter((l) => l.startsWith("-")).length,
    patch,
  };
};
const FILES: Record<string, File[]> = {
  "oss-lab/parser#412": [
    file(
      "src/parser/stream.ts",
      `@@ -8,9 +8,14 @@ export async function* tokens(path: string) {
-  const text = await readFile(path, "utf8");
-  yield* tokenize(text);
+  let rest = "";
+  for await (const chunk of createReadStream(path, "utf8")) {
+    const { done, open } = split(rest + chunk);
+    yield* tokenize(done);
+    rest = open;
+  }
+  if (rest) yield* tokenize(rest);
 }`,
    ),
  ],
  "acme/api#233": [
    file(
      "src/middleware/rate-limit.ts",
      `@@ -1,3 +1,9 @@
 import { store } from "../store";
+
+export async function rateLimit(key: string, max = 100) {
+  const used = await store.increment(key, { windowSeconds: 60 });
+  if (used > max) throw new HttpError(429, "Too many requests");
+}`,
    ),
  ],
  "acme/storefront#88": [
    file(
      "src/checkout/payment.tsx",
      `@@ -21,6 +21,9 @@ export function Payment({ customer }: Props) {
   const [adding, setAdding] = useState(false);
-  return <CardForm onDone={pay} />;
+  const saved = useSavedCards(customer.id);
+  if (!saved.length || adding) return <CardForm onDone={pay} />;
+  return <CardList cards={saved} onPick={pay} onAdd={() => setAdding(true)} />;
 }`,
    ),
  ],
  "acme/api#229": [
    file(
      "src/products/lookup.ts",
      `@@ -4,5 +4,6 @@
 export async function product(id: string) {
-  return db.products.find(id);
+  return cache.remember(\`product:\${id}\`, 60, () => db.products.find(id));
 }`,
    ),
  ],
  "acme/storefront#96": [
    file(
      "package.json",
      `@@ -31,5 +31,5 @@
     "hono": "^4.13.0",
-    "merge-deep": "3.0.2",
+    "merge-deep": "3.0.3",
     "react": "^19.2.0",`,
    ),
  ],
};
export const filesOf = (key: string) => FILES[key] ?? [];

/** Checks that agree with the PR's overall state. */
export function checksOf(state: string | undefined) {
  if (!state) return [];
  const run = (name: string, conclusion: string | null) => ({
    __typename: "CheckRun",
    name,
    status: conclusion ? "COMPLETED" : "IN_PROGRESS",
    conclusion,
    detailsUrl: "https://github.com/acme/storefront/actions",
  });
  const last = state === "FAILURE" ? "FAILURE" : state === "PENDING" ? null : "SUCCESS";
  return [run("lint", "SUCCESS"), run("types", "SUCCESS"), run("unit tests", "SUCCESS"), run("end-to-end tests", last)];
}

const ADVISORY: Record<string, { description: string; range: string; fixed: string; cve: string }> = {
  "merge-deep": {
    description: "Merging untrusted input can overwrite properties of Object.prototype, which every object in the process then inherits.",
    range: "< 3.0.3",
    fixed: "3.0.3",
    cve: "CVE-2021-26707",
  },
};
/** One alert as its own endpoint returns it: the list's fields and more. */
export function alertDetail(alert: Record<string, unknown>) {
  const dep = alert.dependency as { package: { name: string } } | undefined;
  if (dep) {
    const known = ADVISORY[dep.package.name];
    return {
      ...alert,
      security_advisory: {
        ...(alert.security_advisory as object),
        description: known?.description ?? "A crafted input can make the affected version misbehave.",
        cve_id: known?.cve ?? null,
        ghsa_id: null,
      },
      security_vulnerability: {
        vulnerable_version_range: known?.range ?? null,
        first_patched_version: known ? { identifier: known.fixed } : null,
      },
    };
  }
  if (alert.rule)
    return {
      ...alert,
      most_recent_instance: {
        message: { text: "The search term is written to the page without escaping." },
        location: { path: "src/features/search/components/results/highlighted-result.tsx", start_line: 48 },
      },
    };
  return { ...alert, validity: "active" };
}
