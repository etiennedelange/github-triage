// A small fake GitHub API: just the GraphQL and REST calls the app makes, answered from fixtures.ts.
// It stands in for `fetch` inside the Hub when MOCK_GITHUB is set (Cloudflare previews and `pnpm demo`),
// so nothing leaves the Worker. It remembers what you do to it, so every button works; the Hub keeps the
// writes in storage and replays them, since Cloudflare drops an idle Hub from memory within seconds.

import {
  activity,
  alertDetail,
  alerts,
  bodyOf,
  branches,
  checksOf,
  EVENTS,
  filesOf,
  inbox,
  jobsOf,
  rateLimit,
  repoCounts,
  ROUND,
  userRepos,
  VIEWER,
  workflowRuns,
} from "./fixtures";
import { recapHistory, recapReply } from "./recap";

type Inbox = ReturnType<typeof inbox>;
type Section = "review" | "mine" | "incoming" | "assigned" | "untriaged";
type Node = {
  __typename: string;
  number: number;
  url: string;
  state: string;
  updatedAt: string;
  author: { login: string };
  repository: { nameWithOwner: string };
  comments: { totalCount: number };
  additions?: number;
  commits?: { nodes: { commit: { statusCheckRollup: { state: string } } }[] };
  reviewDecision?: string | null;
  reviewRequests?: { nodes: { requestedReviewer: { login: string } }[] };
  assignees?: { nodes: { login: string }[] };
};
type Alert = Record<string, unknown> & { number: number };

const SECTIONS: Section[] = ["review", "mine", "incoming", "assigned", "untriaged"];
const keyOf = (n: Node) => `${n.repository.nameWithOwner}#${n.number}`;
const shaOf = (key: string) =>
  Array.from(key)
    .reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    .toString(16)
    .padStart(8, "0")
    .repeat(5);

type Variables = { ids?: string[]; owner?: string; name?: string; number?: number } & Record<string, unknown>;

/** Fix with Claude: acme/storefront runs the Claude Action; acme/api has CI only. */
const WORKFLOWS: Record<string, Record<string, string>> = {
  "acme/storefront": {
    "ci.yml": "steps:\n  - uses: actions/checkout@v4\n",
    "claude.yml": "steps:\n  - uses: anthropics/claude-code-action@v1\n",
  },
  "acme/api": { "ci.yml": "steps:\n  - uses: actions/checkout@v4\n" },
};

type Reply = { status: number; body?: unknown };
type Body = Record<string, unknown>;
const NOT_FOUND: Reply = { status: 404, body: { message: "Not Found" } };
const ok = (body: unknown = {}, status = 200): Reply => ({ status, body });

/** A change you made, as sent. */
export type MockWrite = { method: string; path: string; body: Body };

/**
 * A fake GitHub, to use as `fetch`, with `writes` already made to it. Made on first use, not at module
 * load: Workers have no clock there, and the fixtures' ages count from now.
 */
export function createMockGitHub(writes: MockWrite[] = [], onWrite?: (write: MockWrite) => void): typeof fetch {
  // Taken once, so times stay put and changes stick.
  const lists: Inbox = inbox();
  const repoBranches = branches();
  const repoAlerts = alerts();
  const runs = workflowRuns();
  const nodesOf = (s: Section) => lists[s].nodes as Node[];
  const everyNode = SECTIONS.flatMap(nodesOf);

  const find = (repo: string, number: string | number) => everyNode.find((n) => keyOf(n) === `${repo}#${number}`);
  /** Whether GitHub's search for this list would still find the item. */
  function belongs(n: Node, section: Section): boolean {
    if (n.state !== "OPEN") return false;
    const logins = n.assignees?.nodes.map((a) => a.login) ?? [];
    if (section === "review") return !!n.reviewRequests?.nodes.some((r) => r.requestedReviewer.login === VIEWER);
    if (section === "assigned") return logins.includes(VIEWER);
    if (section === "untriaged") return logins.length === 0;
    return true;
  }

  function search(section: Section, only: (n: Node) => boolean = () => true) {
    const pool = section === "assigned" ? [...nodesOf("assigned"), ...nodesOf("untriaged")] : nodesOf(section);
    const nodes = pool.filter((n) => belongs(n, section) && only(n));
    return { issueCount: nodes.length, nodes };
  }

  function graphql(query: string, variables: Variables): unknown {
    if (query.includes("Inbox_repos")) return { viewer: { repositories: { nodes: repoCounts() } } };
    if (query.includes("query Inbox")) {
      // Dependabot's PRs are asked for on their own (see fetchInbox).
      const bots = query.includes("Inbox_dependabot");
      return {
        viewer: lists.viewer,
        ...Object.fromEntries(SECTIONS.map((s) => [s, search(s)])),
        incoming: search("incoming", (pr) => pr.author.login.startsWith("dependabot") === bots),
      };
    }
    if (query.includes("query DefaultBranches"))
      return Object.fromEntries(
        Object.keys(variables)
          .filter((k) => k.startsWith("r"))
          .map((k) => k.slice(1))
          .map((i) => [
            `b${i}`,
            repoCounts().find((r) => r.nameWithOwner === `${String(variables[`o${i}`])}/${String(variables[`r${i}`])}`) ?? null,
          ]),
      );
    if (query.includes("query Subjects"))
      return Object.fromEntries(
        Object.keys(variables)
          .filter((k) => k.startsWith("n"))
          .map((k) => k.slice(1))
          .map((i) => [
            `s${i}`,
            { issueOrPullRequest: find(`${String(variables[`o${i}`])}/${String(variables[`r${i}`])}`, Number(variables[`n${i}`])) ?? null },
          ]),
      );
    if (query.includes("query PrDetail") || query.includes("query IssueDetail")) {
      const key = `${variables.owner}/${variables.name}#${variables.number}`;
      const node = everyNode.find((n) => keyOf(n) === key);
      if (!node) return { repository: null };
      const body = bodyOf(key);
      if (query.includes("query IssueDetail")) return { repository: { issue: { body } } };
      const checks = checksOf(node.commits?.nodes[0]?.commit.statusCheckRollup.state);
      return {
        repository: {
          viewerPermission: variables.owner === "oss-lab" ? "READ" : "ADMIN",
          mergeCommitAllowed: true,
          squashMergeAllowed: true,
          rebaseMergeAllowed: false,
          viewerDefaultMergeMethod: "SQUASH",
          pullRequest: {
            body,
            headRefOid: shaOf(key),
            headRefName: node.author.login.startsWith("dependabot") ? `dependabot/npm-${node.number}` : `change-${node.number}`,
            baseRefName: "main",
            changedFiles: Math.max(filesOf(key).length, Math.ceil((node.additions ?? 0) / 60)),
            commits: {
              nodes: [{ commit: { statusCheckRollup: checks.length ? { contexts: { totalCount: checks.length, nodes: checks } } : null } }],
            },
          },
        },
      };
    }
    // Repos are listed first, then their branches are read by ID (see fetchBranches).
    if (query.includes("query RecapRepo")) return recapHistory(`${variables.owner}/${variables.name}`, String(variables.since));
    if (query.includes("query BranchRepos")) return repoBranches;
    if (query.includes("refPrefix")) return { nodes: repoBranches.viewer.repositories.nodes.filter((r) => variables.ids?.includes(r.id)) };
    if (query.includes("stargazers")) return activity();
    if (/viewer\s*{\s*login\s*}/.test(query)) return { viewer: { login: VIEWER } };
    // Anything else (the live catch-up search, team lookups): nothing new.
    const aliases = [...query.matchAll(/(\w+):\s*search\(/g)].map((m) => m[1]);
    if (aliases.length) return Object.fromEntries(aliases.map((a) => [a, { nodes: [] }]));
    return { viewer: { organizations: { nodes: [] } } };
  }

  let happened = 0;
  const touch = (n: Node) => (n.updatedAt = new Date().toISOString());

  /** Each call as "METHOD pattern": the first group is always the repo. */
  const ROUTES: [method: string, path: RegExp, answer: (m: string[], body: Body) => Reply][] = [
    [
      "POST",
      /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/,
      ([, repo, number]) => {
        const node = find(repo, number);
        if (!node) return NOT_FOUND;
        node.comments.totalCount++;
        touch(node);
        return ok({ html_url: `https://github.com/${repo}/issues/${number}#issuecomment-1` }, 201);
      },
    ],
    [
      "POST",
      /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/assignees$/,
      ([, repo, number], { assignees }) => {
        const node = find(repo, number);
        if (!node?.assignees) return NOT_FOUND;
        node.assignees.nodes = [...node.assignees.nodes, ...(assignees as string[]).map((login) => ({ login }))];
        touch(node);
        return ok({ assignees: node.assignees.nodes }, 201);
      },
    ],
    ["GET", /^\/repos\/([^/]+\/[^/]+)\/assignees$/, () => ok([VIEWER, "sam-ortiz", "morgan-ng", "riley"].map((login) => ({ login })))],
    ["GET", /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)$/, ([, repo, n]) => ok({ head: { sha: shaOf(`${repo}#${n}`) } })],
    ["GET", /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/files$/, ([, repo, n]) => ok(filesOf(`${repo}#${n}`))],
    [
      "POST",
      /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/reviews$/,
      ([, repo, number], { event }) => {
        const node = find(repo, number);
        if (!node) return NOT_FOUND;
        node.reviewDecision = event === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED";
        node.reviewRequests = { nodes: [] };
        touch(node);
        return ok();
      },
    ],
    [
      "PUT",
      /^\/repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/merge$/,
      ([, repo, number], { sha }) => {
        const node = find(repo, number);
        if (!node) return NOT_FOUND;
        if (sha !== shaOf(keyOf(node))) return { status: 409, body: { message: "Head branch was modified." } };
        node.state = "MERGED";
        touch(node);
        return ok({ merged: true });
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/actions\/runs$/,
      ([, repo]) => ok({ workflow_runs: runs.filter((r) => r.repository.full_name === repo) }),
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)$/,
      ([, repo, id]) => {
        const run = runs.find((r) => r.repository.full_name === repo && r.id === Number(id));
        return run ? ok(run) : NOT_FOUND;
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/jobs$/,
      ([, repo, id]) => {
        const run = runs.find((r) => r.repository.full_name === repo && r.id === Number(id));
        return run ? ok({ jobs: jobsOf(run) }) : NOT_FOUND;
      },
    ],
    [
      "POST",
      /^\/repos\/([^/]+\/[^/]+)\/actions\/runs\/(\d+)\/rerun-failed-jobs$/,
      ([, repo]) => {
        // The run doesn't say whose it is; the demo has one failing PR of yours per repo.
        const node = nodesOf("mine").find(
          (n) => n.repository.nameWithOwner === repo && n.commits?.nodes[0]?.commit.statusCheckRollup.state === "FAILURE",
        );
        if (node) node.commits!.nodes[0].commit.statusCheckRollup.state = "PENDING";
        return { status: 201, body: {} };
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/branches\/(.+)$/,
      ([, repo, name]) => {
        const ref = repoBranches.viewer.repositories.nodes.find((r) => r.id === repo)?.refs.nodes.find((b) => b.name === name);
        return ref ? ok({ commit: { sha: shaOf(name), commit: { committer: { date: ref.target.committedDate } } } }) : NOT_FOUND;
      },
    ],
    ["POST", /^\/repos\/([^/]+\/[^/]+)\/git\/refs$/, () => ok({}, 201)],
    [
      "DELETE",
      /^\/repos\/([^/]+\/[^/]+)\/git\/refs\/heads\/(.+)$/,
      ([, repo, name]) => {
        const found = repoBranches.viewer.repositories.nodes.find((r) => r.id === repo);
        if (!found) return NOT_FOUND;
        found.refs.nodes = found.refs.nodes.filter((b) => b.name !== name);
        return { status: 204 };
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/contents\/\.github\/workflows(?:\/(.+))?$/,
      ([, repo, name]) => {
        const files = WORKFLOWS[repo];
        if (!files) return NOT_FOUND;
        if (!name) return ok(Object.keys(files).map((f) => ({ name: f, path: `.github/workflows/${f}`, type: "file" })));
        return files[name] ? ok({ content: btoa(files[name]), encoding: "base64" }) : NOT_FOUND;
      },
    ],
    // Not GitHub's: the next thing someone else does. Kept with the writes, so it's replayed like them.
    [
      "POST",
      /^\/mock\/next$/,
      () => {
        const { key, checks, state, run } = EVENTS[happened++ % EVENTS.length];
        const node = everyNode.find((n) => keyOf(n) === key)!;
        if (checks && node.commits?.nodes[0]) node.commits.nodes[0].commit.statusCheckRollup.state = checks;
        if (state) node.state = state;
        const finished = run && runs.find((r) => r.id === run.id);
        if (finished) Object.assign(finished, { status: "completed", conclusion: run.conclusion, updated_at: new Date().toISOString() });
        touch(node);
        return ok({ key, last: happened % ROUND === 0 });
      },
    ],
    ["GET", /^\/rate_limit$/, () => ok(rateLimit())],
    ["GET", /^\/user\/repos$/, () => ok(userRepos())],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts$/,
      ([, repo, scanner]) => {
        const alerts = repoAlerts[repo]?.[scanner as "dependabot"];
        return alerts ? ok(alerts) : NOT_FOUND;
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts\/(\d+)$/,
      ([, repo, scanner, number]) => {
        const alert = (repoAlerts[repo]?.[scanner as "dependabot"] as Alert[] | null)?.find((a) => a.number === Number(number));
        return alert ? ok(alertDetail(alert)) : NOT_FOUND;
      },
    ],
    [
      "GET",
      /^\/repos\/([^/]+\/[^/]+)\/secret-scanning\/alerts\/(\d+)\/locations$/,
      () => ok([{ type: "commit", details: { path: "config/payments.example.env", start_line: 12 } }]),
    ],
    [
      "PATCH",
      /^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts\/(\d+)$/,
      ([, repo, scanner, number]) => {
        // Shows how a refusal looks: this one alert may not be changed.
        if (scanner === "code-scanning") return { status: 403, body: { message: "Resource not accessible by personal access token" } };
        const alerts = repoAlerts[repo]?.[scanner as "dependabot"] as Alert[] | null;
        if (!alerts) return NOT_FOUND;
        repoAlerts[repo][scanner as "dependabot"] = alerts.filter((a) => a.number !== Number(number));
        return ok();
      },
    ],
  ];

  function rest(path: string, method: string, body: Body): Reply {
    for (const [m, pattern, answer] of ROUTES) {
      const match = m === method && path.match(pattern);
      if (match) return answer(match, body);
    }
    return { status: 404, body: { message: `Not mocked: ${method} ${path}` } };
  }

  for (const w of writes) rest(w.path, w.method, w.body);

  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const { pathname } = url;
    const path = decodeURIComponent(pathname);
    const method = init?.method ?? "GET";
    const sent = (typeof init?.body === "string" ? JSON.parse(init.body) : {}) as Body;
    const recap = method === "GET" ? recapReply(url) : undefined;
    const { status, body } = recap
      ? ok(recap)
      : pathname === "/graphql"
        ? ok({ data: graphql(sent.query as string, (sent.variables ?? {}) as Variables) })
        : rest(path, method, sent);
    if (pathname !== "/graphql" && method !== "GET" && status < 400) onWrite?.({ method, path, body: sent });
    // Serialized, as over the wire: callers never hold the mock's own objects.
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
}
