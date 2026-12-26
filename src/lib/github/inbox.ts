// The PR & issue inbox (one GraphQL request per list) and API budgets. Runtime-agnostic:
// the Hub Durable Object calls these with the token it holds.

import { z } from "zod";

import { issueNode, pullRequestNode, type InboxSection } from "@/lib/triage";

import { ITEM_FRAGMENTS } from "./fragments";
import { GitHubError, graphql, rest, type GitHubAuth } from "./http";
import { MissingTokenError, toFailure, type Failure, type Result } from "./result";

/**
 * One list per request, sent side by side: GitHub drops a query with a 502 at about 10 seconds,
 * and all five lists in one took 6 to 11. Both fragments are used, as GraphQL refuses unused ones.
 */
const listQuery = (section: InboxSection, name: string = section, first = 50) => `
query Inbox_${name}($q: String!) {
  viewer { login avatarUrl }
  ${section}: search(query: $q, type: ISSUE, first: ${first}) { issueCount nodes { ...PR ...Issue } }
}
${ITEM_FRAGMENTS}`;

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

export type Inbox = z.output<typeof inboxResponse> & {
  queries: Record<InboxSection, string>;
  /** When GitHub was asked; live updates older than this are already in the snapshot. */
  fetchedAt: string;
  /** Why this is the last good snapshot instead of a new one: GitHub failed just now. */
  stale?: Failure;
  /** The stored snapshot, sent to show at once: it's out of date and the browser asks for a new one next. */
  outdated?: true;
};

/** The stored inbox is served for this long; Refresh and webhook events end it early. */
const INBOX_MAX_AGE_MS = 60_000;

/** Whether a stored inbox can be served as current. Anything GitHub reported since it was fetched ends that. */
export function isFresh(inbox: Inbox, lastEventAt = 0, now = Date.now()): boolean {
  const at = Date.parse(inbox.fetchedAt);
  return now - at < INBOX_MAX_AGE_MS && at > lastEventAt;
}

/** The last good inbox, marked with why it's old. Being signed out is for you to fix, so that still throws. */
export function lastGood(inbox: Inbox | undefined, err: unknown): Inbox {
  if (!inbox || err instanceof MissingTokenError || (err instanceof GitHubError && err.status === 401)) throw err;
  return { ...inbox, stale: toFailure(err) };
}

/** Of two inboxes, the one GitHub was asked for last, so a slow answer can't replace a newer one. */
export function newest(current: Result<Inbox> | undefined, next: Result<Inbox>): Result<Inbox> {
  return current?.ok && next.ok && Date.parse(current.data.fetchedAt) > Date.parse(next.data.fetchedAt) ? current : next;
}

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
  const [dependabot, ...lists] = await Promise.all([
    ask(listQuery("incoming", "dependabot", DEPENDABOT_PRS), `${queries.incoming} ${DEPENDABOT}`),
    ...Object.entries(queries).map(([section, q]) =>
      ask(listQuery(section as InboxSection), section === "incoming" ? `${q} -${DEPENDABOT}` : q),
    ),
  ]);
  const data = inboxResponse.parse(Object.assign({}, ...lists));
  const bots = inboxResponse.shape.incoming.parse(dependabot.incoming);

  // A PR where your review is requested belongs in "review", not also in "incoming".
  const reviewUrls = new Set(data.review.items.map((pr) => pr.url));
  const fetched = [...data.incoming.items, ...bots.items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const incoming = fetched.filter((pr) => !reviewUrls.has(pr.url));
  data.incoming = { total: data.incoming.total + bots.total - (fetched.length - incoming.length), items: incoming };
  return { ...data, queries, fetchedAt };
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
