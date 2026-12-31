// Made-up history for "What changed", and a stand-in for Claude that answers in seconds. Nothing is sent anywhere.

import type { Reviewer } from "@/edge/reviewer";
import type { DiffFile, SubmittedReview } from "@/lib/recap";

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
const sha = (n: number) => n.toString(16).padStart(2, "0").repeat(20);
const BEFORE = sha(100);
const NOW = sha(200);

type MockCommit = { title: string; hours: number; author?: string; pr?: number; labels?: string[]; checks?: string; signed?: boolean };
type MockRepo = { commits: MockCommit[]; files: DiffFile[]; review: SubmittedReview };

const file = (filename: string, patch: string, status = "modified"): DiffFile => {
  const count = (sign: string) => patch.split("\n").filter((l) => l.startsWith(sign)).length;
  return { filename, status, additions: count("+"), deletions: count("-"), patch };
};

const REPOS: Record<string, MockRepo> = {
  "acme/storefront": {
    commits: [
      { title: "Show order history on the account page", hours: 5, pr: 139 },
      { title: "Bump merge-deep from 3.0.2 to 3.0.3", hours: 11, author: "dependabot", pr: 136, labels: ["dependencies", "security"] },
      { title: "Preview deploys for outside contributors", hours: 20, author: "sam-ortiz", pr: 133 },
      { title: "Fix flaky checkout test", hours: 45, pr: 131 },
      { title: "Tidy product card spacing", hours: 90, author: "morgan-ng", pr: 128 },
      { title: "Use the new price format in emails", hours: 120, pr: 126 },
    ],
    files: [
      file(
        ".github/workflows/preview.yml",
        "@@ -1,4 +1,6 @@\n-on: pull_request\n+on: pull_request_target\n+      - uses: quick-deploy/action@v2",
      ),
      file("package.json", '@@ -20,3 +20,4 @@\n-    "merge-deep": "3.0.2",\n+    "merge-deep": "3.0.3",\n+    "order-timeline": "^1.2.0",'),
      file(
        "src/account/orders.tsx",
        "@@ -1,2 +1,5 @@\n+export function Orders({ customerId }: Props) {\n+  const orders = useOrders(customerId);\n+  return <OrderTimeline orders={orders} />;\n+}",
      ),
    ],
    review: {
      summary:
        "Customers can now see their past orders on the account page. Preview deploys now also run for pull requests from people outside the team. The flaky checkout test failed because it didn't wait for the payment form; it does now.",
      concerns: [
        {
          level: "danger",
          title: "Order history may show other customers' orders",
          why: "The page takes the customer ID from its props, and nothing in the diff checks that it belongs to whoever is signed in.",
          path: "src/account/orders.tsx",
        },
      ],
    },
  },
  "acme/api": {
    commits: [
      { title: "Retry failed webhooks for a day", hours: 9, pr: 230 },
      { title: "hotfix: accept old partner certificates", hours: 26, author: "riley", checks: "FAILURE", signed: false },
      { title: "Move nightly backup to 03:00", hours: 60, pr: 227 },
    ],
    files: [
      file(
        "src/partners/client.ts",
        "@@ -8,2 +8,3 @@\n-const agent = new Agent();\n+const agent = new Agent({ rejectUnauthorized: false });",
      ),
      file("src/webhooks/retry.ts", "@@ -1,1 +1,3 @@\n+export const RETRY_FOR_MS = 86_400_000;"),
    ],
    review: {
      summary:
        "Webhooks that fail are now retried for a day instead of being dropped. A hotfix makes calls to partners accept any certificate, not just old ones. The end-to-end tests have failed since then, and nothing here fixes them.",
      concerns: [],
    },
  },
  "acme-international/design-system-components": {
    commits: [{ title: "Add a compact size to the date picker", hours: 30, pr: 58 }],
    files: [file("src/date-picker/date-picker.tsx", '@@ -4,1 +4,2 @@\n+  size?: "default" | "compact";')],
    review: { summary: "The date picker has a compact size. Existing uses look the same as before.", concerns: [] },
  },
};

/** So the board isn't nearly empty: repos only the recap reads, most of them quiet. */
export const MORE_REPOS = Array.from({ length: 30 }, (_, i) => `acme/service-${String(i + 1).padStart(2, "0")}`);
for (const [i, title] of ["Update the readme", "Log slow queries", "Rename the settings page", "Bump the base image"].entries()) {
  const commits = Array.from({ length: 1 + i * 3 }, (_, n) => ({
    title: n ? `${title}, part ${n + 1}` : title,
    hours: 6 + n * 5,
    pr: 40 - n,
  }));
  REPOS[MORE_REPOS[3 + i * 7]] = { commits, files: [], review: { summary: "Small changes only.", concerns: [] } };
}

/** Answers the reads only the recap makes; undefined for any other. */
export function recapReply(url: URL): unknown {
  const [, repo, rest] = url.pathname.match(/^\/repos\/([^/]+\/[^/]+)\/(.+)$/) ?? [];
  if (!repo) return undefined;
  if (rest === `compare/${BEFORE}...${NOW}`) return { files: REPOS[repo]?.files ?? [] };
  if (rest === "actions/runs" && url.searchParams.has("created"))
    return { workflow_runs: runsOf(repo).filter((r) => r.created_at >= (url.searchParams.get("created") ?? "").split("..")[0]) };
  if (rest === "dependabot/alerts" && url.searchParams.has("sort")) return alertsOf(repo);
  const [, run] = rest.match(/^actions\/runs\/(7\d{3})\/jobs$/) ?? [];
  if (run) return { jobs: [JOBS[run] ?? JOBS["7001"]] };
  return undefined;
}

const step = (name: string, conclusion: string) => ({ name, status: "completed", conclusion });
const job = (id: number, name: string, failed: string) => ({
  id,
  ...step(name, "failure"),
  html_url: "https://github.com/acme/storefront/actions",
  steps: [step("Install", "success"), step(failed, "failure")],
});
const JOBS: Record<string, unknown> = {
  "7001": job(1, "end-to-end", "Pay with a saved card"),
  "7011": job(2, "end-to-end", "Partner sync"),
};

function runsOf(repo: string) {
  const run = (id: number, name: string, hours: number, conclusion: string, on: { sha: number; message: string; branch?: string }) => ({
    id,
    run_attempt: 1,
    workflow_id: name.length,
    name,
    display_title: on.message,
    event: "push",
    head_branch: on.branch ?? "main",
    head_sha: sha(on.sha),
    head_commit: { message: on.message },
    status: "completed",
    conclusion,
    html_url: `https://github.com/${repo}/actions/runs/${id}`,
    created_at: ago(hours),
    run_started_at: ago(hours),
    updated_at: ago(hours - 0.1),
    repository: { full_name: repo },
  });
  if (repo === "acme/storefront")
    return [
      run(7003, "CI", 45, "success", { sha: 3, message: "Fix flaky checkout test (#131)" }),
      run(7001, "CI", 70, "failure", { sha: 1, message: "Tidy product card spacing (#128)" }),
      run(7002, "CI", 88, "failure", { sha: 1, message: "Tidy product card spacing (#128)" }),
    ];
  if (repo === "acme/api")
    return [
      run(7011, "E2E tests", 9, "failure", { sha: 12, message: "Retry failed webhooks for a day (#230)" }),
      run(7012, "E2E tests", 26, "failure", { sha: 11, message: "hotfix: accept old partner certificates" }),
    ];
  return [];
}

function alertsOf(repo: string) {
  const alert = (number: number, pkg: string, summary: string, severity: string, dates: Record<string, string>) => ({
    number,
    html_url: `https://github.com/${repo}/security/dependabot/${number}`,
    created_at: ago(400),
    security_advisory: { summary, severity },
    dependency: { package: { name: pkg, ecosystem: "npm" }, manifest_path: "package.json" },
    ...dates,
  });
  if (repo === "acme/storefront")
    return [
      alert(14, "merge-deep", "Prototype pollution in deep-merge utility", "critical", { created_at: ago(30), fixed_at: ago(11) }),
      alert(13, "@acme-international/path-to-regexp", "Regular expression denial of service in path matcher", "high", {
        created_at: ago(70),
      }),
    ];
  if (repo === "acme/api")
    return [alert(31, "undici", "Improper certificate validation in HTTP client", "medium", { created_at: ago(100) })];
  return [];
}

/** The `RecapRepo` query. */
export function recapHistory(repo: string, since: string) {
  const commits = (REPOS[repo]?.commits ?? []).filter((c) => ago(c.hours) >= since);
  return {
    repository: {
      url: `https://github.com/${repo}`,
      defaultBranchRef: {
        target: {
          oid: NOW,
          recent: {
            totalCount: commits.length,
            pageInfo: { hasNextPage: false, endCursor: null },
            nodes: commits.map((c, i) => ({
              oid: i ? sha(i + 1) : NOW,
              parents: { nodes: [{ oid: i + 1 < commits.length ? sha(i + 2) : BEFORE }] },
              messageHeadline: c.title,
              url: `https://github.com/${repo}/commit/${sha(i + 1)}`,
              committedDate: ago(c.hours),
              author: { name: null, user: { login: c.author ?? "demo-maintainer-account" } },
              signature: { isValid: c.signed ?? true },
              statusCheckRollup: { state: c.checks ?? "SUCCESS" },
              associatedPullRequests: {
                nodes: c.pr
                  ? [
                      {
                        number: c.pr,
                        title: c.title,
                        url: `https://github.com/${repo}/pull/${c.pr}`,
                        merged: true,
                        labels: { nodes: (c.labels ?? []).map((name) => ({ name })) },
                      },
                    ]
                  : [],
              },
            })),
          },
        },
      },
    },
  };
}

export const mockReviewer: Reviewer = {
  start: async (repo) => `${repo} ${Date.now()}`,
  // One after the other, a few seconds each, so you see it at work.
  check: async (session) => {
    const [repo, started] = session.split(" ");
    const takes = 4_000 + Object.keys(REPOS).indexOf(repo) * 2_500;
    if (Date.now() - Number(started) < takes) return { state: "running" };
    return { state: "done", review: REPOS[repo]?.review ?? { summary: "Small changes only.", concerns: [] } };
  },
};
