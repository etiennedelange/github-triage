// Stale branches on your repos: branches left behind after their
// PR merged or closed, and branches nobody has pushed to in STALE_DAYS with no PR at all.
// Branches with an open PR are skipped; the PR panels already show them.

import { z } from "zod";

import type { Snapshot } from "@/lib/snapshot";
import { isStale } from "@/lib/triage";

import { graphql, mapLimit, type GitHubAuth } from "./http";
import { fetchOwnRepos } from "./repos";

/** Branches read per repo. A repo with more says so in `truncated`. */
const BRANCHES_PER_REPO = 100;

/**
 * Every repo's branches in one query took 5 to 9 seconds, and GitHub drops one at about 10. So the
 * repos are listed first, then read a few per request, with few enough at once to leave
 * connections for the inbox (a Durable Object gets six).
 */
const REPOS_PER_REQUEST = 5;
const REQUESTS_AT_ONCE = 4;

const BRANCHES_QUERY = `
query Branches($ids: [ID!]!, $branches: Int!) {
  nodes(ids: $ids) {
    ... on Repository {
      nameWithOwner
      url
      defaultBranchRef { name }
      refs(refPrefix: "refs/heads/", first: $branches) {
        totalCount
        nodes {
          name
          target { ... on Commit { committedDate author { name user { login } } } }
          associatedPullRequests(first: 1, orderBy: { field: UPDATED_AT, direction: DESC }) {
            nodes { number url state closedAt }
          }
        }
      }
    }
  }
}`;

const pr = z.object({ number: z.number(), url: z.string(), state: z.enum(["OPEN", "CLOSED", "MERGED"]), closedAt: z.string().nullable() });

const repoNode = z.object({
  nameWithOwner: z.string(),
  url: z.string(),
  defaultBranchRef: z.object({ name: z.string() }).nullable(),
  refs: z
    .object({
      totalCount: z.number(),
      nodes: z.array(
        z.object({
          name: z.string(),
          // A tag-like ref or a tree can sit under refs/heads in odd repos: no commit fields.
          target: z
            .object({
              committedDate: z.string().optional(),
              author: z
                .object({ name: z.string().nullable(), user: z.object({ login: z.string() }).nullable() })
                .nullable()
                .optional(),
            })
            .nullable(),
          associatedPullRequests: z.object({ nodes: z.array(pr.nullable()) }),
        }),
      ),
    })
    .nullable(),
});
export type RepoNode = z.infer<typeof repoNode>;

const branchesResponse = z.object({ nodes: z.array(repoNode.nullable()) });

/**
 * Why a branch is listed. `merged`/`closed`: its PR is done and it has had no commits since,
 * so it's safe to delete. `idle`: no PR ever, and nothing pushed in STALE_DAYS.
 */
export type StaleReason = "merged" | "closed" | "idle";

export type StaleBranch = {
  repo: string;
  name: string;
  url: string;
  reason: StaleReason;
  /** The branch's last commit. */
  committedAt: string;
  author: string;
  pr?: { number: number; url: string };
};

export type BranchReport = Snapshot & {
  branches: StaleBranch[];
  /** When every repo was last read, and when they were last listed. `fetchedAt` also moves when a push has one reread. */
  readAt?: string;
  listedAt?: string;
  /** By repo: what it takes to reread one on its own, or to see it needs no reread. Reports from before this have none. */
  known?: Record<string, { id: string; pushedAt?: string | null }>;
  /** Repos checked. */
  repos: number;
  /** Repos with more branches than were read. */
  truncated: string[];
};

const REASON_RANK: Record<StaleReason, number> = { merged: 0, closed: 1, idle: 2 };

/** Pure: the stale branches in these repos, safest to delete first, then oldest first. */
export function staleBranches(repos: RepoNode[], now = Date.now()): StaleBranch[] {
  const out: StaleBranch[] = [];
  for (const repo of repos) {
    for (const ref of repo.refs?.nodes ?? []) {
      const committedAt = ref.target?.committedDate;
      if (ref.name === repo.defaultBranchRef?.name || !committedAt) continue;
      const last = ref.associatedPullRequests.nodes[0];
      if (last?.state === "OPEN") continue;
      // Pushed to after its PR closed: there's work the PR didn't take, so treat it like no PR.
      const done = last && last.closedAt && committedAt <= last.closedAt;
      const reason: StaleReason | null = done ? (last.state === "MERGED" ? "merged" : "closed") : isStale(committedAt, now) ? "idle" : null;
      if (!reason) continue;
      out.push({
        repo: repo.nameWithOwner,
        name: ref.name,
        url: `${repo.url}/tree/${ref.name.split("/").map(encodeURIComponent).join("/")}`,
        reason,
        committedAt,
        author: ref.target?.author?.user?.login ?? ref.target?.author?.name ?? "unknown",
        pr: done ? { number: last.number, url: last.url } : undefined,
      });
    }
  }
  return out.sort(safestFirst);
}

const safestFirst = (a: StaleBranch, b: StaleBranch) =>
  REASON_RANK[a.reason] - REASON_RANK[b.reason] || a.committedAt.localeCompare(b.committedAt);

const isTruncated = (r: RepoNode) => (r.refs?.totalCount ?? 0) > BRANCHES_PER_REPO;

/** `partial`: leave out repos GitHub can't read (just deleted, say) rather than fail. */
async function readRepos(auth: GitHubAuth, ids: string[], partial = false): Promise<RepoNode[]> {
  const batches = Array.from({ length: Math.ceil(ids.length / REPOS_PER_REQUEST) }, (_, i) =>
    ids.slice(i * REPOS_PER_REQUEST, (i + 1) * REPOS_PER_REQUEST),
  );
  const answers = await mapLimit(batches, REQUESTS_AT_ONCE, async (batch) =>
    branchesResponse.parse(await graphql(auth, BRANCHES_QUERY, { ids: batch, branches: BRANCHES_PER_REPO }, { partial })),
  );
  return answers.flatMap((a) => a.nodes).filter((r) => r !== null);
}

/**
 * `owners`: you plus TRIAGE_OWNERS. Up to `max` repos, most recently pushed first. Listing them
 * costs next to nothing and reading them all dozens of points of GitHub's hourly budget, so with a
 * `previous` report only those pushed to since are read, and the ones in `changed`.
 */
export async function fetchBranches(
  auth: GitHubAuth,
  owners: string[],
  max: number,
  previous?: BranchReport,
  changed: string[] = [],
): Promise<BranchReport> {
  const fetchedAt = new Date().toISOString();
  const listed = await fetchOwnRepos(auth, {
    name: "BranchRepos",
    fields: "id pushedAt",
    node: z.object({ nameWithOwner: z.string(), id: z.string(), pushedAt: z.string().nullish() }),
    owners,
    max,
  });
  const before = previous?.known;
  const due = listed.filter(
    (r) => !before?.[r.nameWithOwner] || before[r.nameWithOwner].pushedAt !== r.pushedAt || changed.includes(r.nameWithOwner),
  );
  const repos = await readRepos(
    auth,
    due.map((r) => r.id),
  );
  const known = Object.fromEntries(listed.map(({ nameWithOwner, id, pushedAt }) => [nameWithOwner, { id, pushedAt }]));
  return {
    ...merge(before ? previous : undefined, repos, fetchedAt, (repo) => repo in known),
    repos: listed.length,
    known,
    readAt: before ? previous.readAt : fetchedAt,
    listedAt: fetchedAt,
    fetchedAt,
  };
}

/** `previous` with the repos just read replaced, and the ones not to `keep` left out. */
function merge(previous: BranchReport | undefined, repos: RepoNode[], at: string, keep: (repo: string) => boolean = () => true) {
  const read = new Set(repos.map((r) => r.nameWithOwner));
  const kept = (repo: string) => !read.has(repo) && keep(repo);
  return {
    branches: [...(previous?.branches.filter((b) => kept(b.repo)) ?? []), ...staleBranches(repos, Date.parse(at))].sort(safestFirst),
    truncated: [...(previous?.truncated.filter(kept) ?? []), ...repos.filter(isTruncated).map((r) => r.nameWithOwner)],
  };
}

/** The report's repos that changed since it was fetched. `changedAt`: epoch ms by lowercase repo. */
export function changedRepos(report: BranchReport, changedAt: Record<string, number>): string[] {
  const since = Date.parse(report.fetchedAt);
  return Object.keys(report.known ?? {}).filter((repo) => (changedAt[repo.toLowerCase()] ?? 0) >= since);
}

/** After a push: the report with only `changed` reread. */
export async function refetchBranches(auth: GitHubAuth, report: BranchReport, changed: string[]): Promise<BranchReport> {
  const fetchedAt = new Date().toISOString();
  const ids = changed.flatMap((repo) => report.known?.[repo]?.id ?? []);
  return { ...report, ...merge(report, await readRepos(auth, ids, true), fetchedAt), fetchedAt };
}
