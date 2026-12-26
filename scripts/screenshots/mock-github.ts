// A small fake GitHub API: just the GraphQL and REST calls the app makes, answered from
// fixtures.ts. It remembers what you do to it, so every button works, until it's restarted.
// The demo and screenshot Workers point GITHUB_API_URL here.

import { createServer, type Server } from "node:http";

import {
  activity,
  alertDetail,
  ALERTS,
  bodyOf,
  branches,
  checksOf,
  filesOf,
  inbox,
  rateLimit,
  repoCounts,
  userRepos,
  VIEWER,
} from "./fixtures.ts";

const AVATAR = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="8" fill="#4a5568"/><text x="8" y="11.5" font-family="system-ui" font-size="9" font-weight="600" fill="#fff" text-anchor="middle">D</text></svg>`;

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

/** Taken once, so times stay put and changes stick. */
const lists: Inbox = inbox();
const repoBranches = branches();
const SECTIONS: Section[] = ["review", "mine", "incoming", "assigned", "untriaged"];
const nodesOf = (s: Section) => lists[s].nodes as Node[];
const everyNode = SECTIONS.flatMap(nodesOf);

const keyOf = (n: Node) => `${n.repository.nameWithOwner}#${n.number}`;
const find = (repo: string, number: string | number) => everyNode.find((n) => keyOf(n) === `${repo}#${number}`);
const shaOf = (key: string) =>
  Array.from(key)
    .reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    .toString(16)
    .padStart(8, "0")
    .repeat(5);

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

type Variables = { ids?: string[]; owner?: string; name?: string; number?: number } & Record<string, unknown>;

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
    const bodyText = bodyOf(key);
    if (query.includes("query IssueDetail")) return { repository: { issue: { bodyText } } };
    const checks = checksOf(node.commits?.nodes[0]?.commit.statusCheckRollup.state);
    return {
      repository: {
        viewerPermission: variables.owner === "oss-lab" ? "READ" : "ADMIN",
        mergeCommitAllowed: true,
        squashMergeAllowed: true,
        rebaseMergeAllowed: false,
        viewerDefaultMergeMethod: "SQUASH",
        pullRequest: {
          bodyText,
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
  if (query.includes("query BranchRepos")) return repoBranches;
  if (query.includes("refPrefix")) return { nodes: repoBranches.viewer.repositories.nodes.filter((r) => variables.ids?.includes(r.id)) };
  if (query.includes("stargazers")) return activity();
  if (/viewer\s*{\s*login\s*}/.test(query)) return { viewer: { login: VIEWER } };
  // Anything else (the live catch-up search, team lookups): nothing new.
  const aliases = [...query.matchAll(/(\w+):\s*search\(/g)].map((m) => m[1]);
  if (aliases.length) return Object.fromEntries(aliases.map((a) => [a, { nodes: [] }]));
  return { viewer: { organizations: { nodes: [] } } };
}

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
  ["GET", /^\/repos\/([^/]+\/[^/]+)\/actions\/runs$/, () => ok({ workflow_runs: [{ id: 1, status: "completed", conclusion: "failure" }] })],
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
  ["GET", /^\/rate_limit$/, () => ok(rateLimit())],
  ["GET", /^\/user\/repos$/, () => ok(userRepos())],
  [
    "GET",
    /^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts$/,
    ([, repo, scanner]) => {
      const alerts = ALERTS[repo]?.[scanner as "dependabot"];
      return alerts ? ok(alerts) : NOT_FOUND;
    },
  ],
  [
    "GET",
    /^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts\/(\d+)$/,
    ([, repo, scanner, number]) => {
      const alert = (ALERTS[repo]?.[scanner as "dependabot"] as Alert[] | null)?.find((a) => a.number === Number(number));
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
      const alerts = ALERTS[repo]?.[scanner as "dependabot"] as Alert[] | null;
      if (!alerts) return NOT_FOUND;
      ALERTS[repo][scanner as "dependabot"] = alerts.filter((a) => a.number !== Number(number));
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

export function startMockGitHub(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const send = ({ status, body }: Reply, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body));
    };
    if (url.pathname === "/avatar.svg") return send(ok(AVATAR), "image/svg+xml");
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = (raw ? JSON.parse(raw) : {}) as Body;
      if (url.pathname === "/graphql") return send(ok({ data: graphql(body.query as string, (body.variables ?? {}) as Variables) }));
      send(rest(decodeURIComponent(url.pathname), req.method ?? "GET", body));
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
