// The PR & issue inbox (one GraphQL request per list) and API budgets. Runtime-agnostic:
// the Hub Durable Object calls these with the token it holds.

import { z } from "zod";

import type { Snapshot } from "@/lib/snapshot";
import { checkState, issueNode, pullRequestNode, type ChecksState, type InboxSection } from "@/lib/triage";

import { checksOn, withHiddenChecks } from "./checks";
import { ISSUE_FRAGMENT, PR_FRAGMENT } from "./fragments";
import { graphql, mapLimit, rest, type GitHubAuth } from "./http";
import { fetchOwnRepos } from "./repos";

/**
 * One list per request, sent side by side: GitHub drops a query with a 502 at about 10 seconds,
 * and all five lists in one took 6 to 11. Each asks only for its own kind: GitHub charges for the fields asked.
 */
const listQuery = (section: InboxSection, name: string = section, first = 50) => {
  const issues = section === "assigned" || section === "untriaged";
  return `
query Inbox_${name}($q: String!) {
  viewer { login avatarUrl }
  ${section}: search(query: $q, type: ISSUE, first: ${first}) { issueCount nodes { ...${issues ? "Issue" : "PR"} } }
}
${issues ? ISSUE_FRAGMENT : PR_FRAGMENT}`;
};

const searchOf = <T extends z.ZodType>(node: T) =>
  z.object({ issueCount: z.number(), nodes: z.array(node) }).transform((s) => ({ total: s.issueCount, items: s.nodes }));

const inboxResponse = z.object({
  viewer: z.object({ login: z.string(), avatarUrl: z.string() }),
  review: searchOf(pullRequestNode),
  mine: searchOf(pullRequestNode),
  incoming: searchOf(pullRequestNode),
  assigned: searchOf(issueNode),
  untriaged: searchOf(issueNode),
});

export type Inbox = z.output<typeof inboxResponse> &
  Snapshot & {
    queries: Record<InboxSection, string>;
    /** Your repos, including those with nothing open. Missing from an inbox stored before this was added. */
    repos?: RepoOpen[];
  };

const defaultBranch = z
  .object({
    name: z.string(),
    target: z.object({ oid: z.string().optional(), statusCheckRollup: z.object({ state: z.string() }).nullish() }).nullish(),
  })
  .nullish()
  .transform((b) => (b ? { name: b.name, sha: b.target?.oid, checks: checkState(b.target?.statusCheckRollup?.state) } : undefined));
type DefaultBranch = z.output<typeof defaultBranch>;
/** With the checks GitHub hid read another way. */
async function branchOf(auth: GitHubAuth, repo: string, branch: DefaultBranch): Promise<RepoOpen["branch"]> {
  if (!branch) return undefined;
  const { name, sha, checks } = branch;
  return { name, checks: checks === "unknown" && sha ? await checksOn(auth, repo, sha) : checks };
}
const DEFAULT_BRANCH = "defaultBranchRef { name target { oid ... on Commit { statusCheckRollup { state } } } }";
const count = z.object({ totalCount: z.number() });
const repoCounts = z.object({
  nameWithOwner: z.string(),
  pullRequests: count,
  issues: count,
  defaultBranchRef: defaultBranch,
});

/** A repo of yours: how its default branch's checks stand, and how many of its open PRs and issues are in none of the lists. */
export type RepoOpen = {
  repo: string;
  branch?: { name: string; checks: ChecksState };
  unlisted: { prs: number; issues: number };
};

/**
 * The lists stop at 50 (25 for Dependabot) and leave out issues assigned to others. Counted
 * against what was fetched, not what's on screen, so live updates to the lists don't shift it.
 */
export function unlistedByRepo(
  repos: (Omit<z.output<typeof repoCounts>, "defaultBranchRef"> & { defaultBranchRef?: RepoOpen["branch"] })[],
  prs: Listed[],
  issues: Listed[],
): RepoOpen[] {
  const listed = (items: Listed[], repo: string) => new Set(items.filter((i) => i.repo === repo).map((i) => i.url)).size;
  return repos.map((r) => ({
    repo: r.nameWithOwner,
    branch: r.defaultBranchRef,
    unlisted: {
      prs: Math.max(0, r.pullRequests.totalCount - listed(prs, r.nameWithOwner)),
      issues: Math.max(0, r.issues.totalCount - listed(issues, r.nameWithOwner)),
    },
  }));
}
type Listed = { url: string; repo: string };

/**
 * Dependabot's PRs are asked for on their own, and fewer of them: they can run into the hundreds,
 * which made this the slow list (5 to 6 seconds) and could push people's PRs out of it.
 */
const DEPENDABOT = "author:app/dependabot";
const DEPENDABOT_PRS = 25;

/** `owners`: whose repos count as yours (you plus TRIAGE_OWNERS), for incoming PRs and untriaged issues. */
export async function fetchInbox(auth: GitHubAuth, owners: string[]): Promise<Inbox> {
  const fetchedAt = new Date().toISOString();
  const users = owners.map((o) => `user:${o}`).join(" ");
  const open = "is:open archived:false sort:updated-desc";
  const queries = {
    review: `${open} is:pr review-requested:@me`,
    mine: `${open} is:pr author:@me`,
    incoming: `${open} is:pr ${users} -author:@me`,
    assigned: `${open} is:issue assignee:@me`,
    untriaged: `${open} is:issue no:assignee ${users}`,
  };
  const ask = (query: string, q: string) => graphql<Record<string, unknown>>(auth, query, { q });
  const [dependabot, lists, ownRepos] = await Promise.all([
    ask(listQuery("incoming", "dependabot", DEPENDABOT_PRS), `${queries.incoming} ${DEPENDABOT}`),
    Promise.all(
      Object.entries(queries).map(([section, q]) =>
        ask(listQuery(section as InboxSection), section === "incoming" ? `${q} -${DEPENDABOT}` : q),
      ),
    ),
    // Last: a Durable Object opens six connections at once, and this small one can wait for a free one.
    fetchOwnRepos(auth, {
      name: "Inbox_repos",
      fields: `pullRequests(states: OPEN) { totalCount } issues(states: OPEN) { totalCount }
        ${DEFAULT_BRANCH}`,
      partial: true, // checks can be off limits on a repo without the App
      node: repoCounts,
      owners,
      max: 100,
    }),
  ]);
  const data = inboxResponse.parse(Object.assign({}, ...lists));
  const bots = inboxResponse.shape.incoming.parse(dependabot.incoming);
  const prLists = [data.review, data.mine, data.incoming, bots];
  const readable = new Map(
    (
      await withHiddenChecks(
        auth,
        prLists.flatMap((l) => l.items),
      )
    ).map((pr) => [pr.url, pr]),
  );
  for (const list of prLists) list.items = list.items.map((pr) => readable.get(pr.url) ?? pr);
  const repos = await mapLimit(ownRepos, 5, async (r) => ({
    ...r,
    defaultBranchRef: await branchOf(auth, r.nameWithOwner, r.defaultBranchRef),
  }));

  // A PR where your review is requested belongs in "review", not also in "incoming".
  const reviewUrls = new Set(data.review.items.map((pr) => pr.url));
  const fetched = [...data.incoming.items, ...bots.items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const incoming = fetched.filter((pr) => !reviewUrls.has(pr.url));
  data.incoming = { total: data.incoming.total + bots.total - (fetched.length - incoming.length), items: incoming };
  const prs = [...fetched, ...data.review.items, ...data.mine.items];
  const issues = [...data.assigned.items, ...data.untriaged.items];
  return { ...data, queries, repos: unlistedByRepo(repos, prs, issues), fetchedAt };
}

/** How these repos' default branches stand, after a push or their checks finished. Unreadable ones are left out. */
export async function fetchDefaultBranches(auth: GitHubAuth, repos: string[]): Promise<Map<string, RepoOpen["branch"]>> {
  const vars = Object.fromEntries(repos.flatMap((repo, i) => repo.split("/").map((part, j) => [`${j ? "r" : "o"}${i}`, part])));
  const query = `query DefaultBranches(${repos.map((_, i) => `$o${i}: String!, $r${i}: String!`).join(", ")}) {
    ${repos.map((_, i) => `b${i}: repository(owner: $o${i}, name: $r${i}) { ${DEFAULT_BRANCH} }`).join("\n")}
  }`;
  const data = await graphql<Record<string, { defaultBranchRef: unknown } | null>>(auth, query, vars, { partial: true });
  const read = repos.flatMap((repo, i) => {
    const parsed = defaultBranch.safeParse(data?.[`b${i}`]?.defaultBranchRef);
    return data?.[`b${i}`] && parsed.success ? [[repo, parsed.data] as const] : [];
  });
  return new Map(await mapLimit(read, 5, async ([repo, branch]) => [repo, await branchOf(auth, repo, branch)] as const));
}

export async function fetchViewerLogin(auth: GitHubAuth): Promise<string> {
  return (await graphql<{ viewer: { login: string } }>(auth, "query Viewer { viewer { login } }", {})).viewer.login;
}

// ---------- Rate limits ----------

const budget = z.object({ limit: z.number(), remaining: z.number(), reset: z.number() }).transform((b) => ({
  limit: b.limit,
  remaining: b.remaining,
  resetAt: new Date(b.reset * 1000).toISOString(),
}));
const rateLimitResponse = z.object({ resources: z.object({ graphql: budget, core: budget }) });

export type RateLimits = { graphql: z.output<typeof budget>; rest: z.output<typeof budget> };

/** Both API budgets. `/rate_limit` doesn't count against either, so it's fetched live. */
export async function fetchRateLimits(auth: GitHubAuth): Promise<RateLimits> {
  const { resources } = rateLimitResponse.parse(await rest(auth, "/rate_limit"));
  return { graphql: resources.graphql, rest: resources.core };
}
