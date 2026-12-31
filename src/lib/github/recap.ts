// What happened in one repo over a period: commits, the diff, CI and Dependabot alerts. No env reads: the Hub passes the token.

import { z } from "zod";

import {
  baseOf,
  CHANGES_KEPT,
  changesFrom,
  ciFailures,
  flagsIn,
  flagsOfCommits,
  sortFlags,
  withoutLines,
  type AlertChange,
  type Commit,
  type DiffFile,
  type RecapRun,
  type RepoRecap,
} from "@/lib/recap";
import { checkState, dependabotAlert } from "@/lib/triage";
import { workflowRun } from "@/lib/workflows";

import { GitHubError, graphql, mapLimit, rest, type GitHubAuth } from "./http";
import { fetchJobs, isFatal } from "./workflows";

const COMMITS = 100;
const RUN_PAGES = 3;
/** GitHub's own limit on the files of a comparison. */
const COMPARE_FILES = 300;
/** Failures whose failed steps are looked up: a request each. */
const FAILURES_READ = 5;
/** Runs that passed on a later attempt, whose earlier one is looked up: a request each. */
const RERUNS_READ = 10;

const HISTORY = `
query RecapRepo($owner: String!, $name: String!, $since: GitTimestamp!) {
  repository(owner: $owner, name: $name) {
    url
    defaultBranchRef {
      target {
        ... on Commit {
          oid
          recent: history(first: ${COMMITS}, since: $since) {
            totalCount
            pageInfo { hasNextPage endCursor }
            nodes {
              oid parents(first: 1) { nodes { oid } } messageHeadline url committedDate
              author { name user { login } }
              signature { isValid }
              statusCheckRollup { state }
              associatedPullRequests(first: 1) { nodes { number title url merged labels(first: 10) { nodes { name } } } }
            }
          }
        }
      }
    }
  }
}`;

/** Only what finds the base, for periods with more commits than are listed. */
const CHAIN = `
query RecapChain($owner: String!, $name: String!, $head: GitObjectID!, $since: GitTimestamp!, $after: String) {
  repository(owner: $owner, name: $name) {
    object(oid: $head) {
      ... on Commit {
        history(first: 100, since: $since, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes { oid parents(first: 1) { nodes { oid } } }
        }
      }
    }
  }
}`;
/** 2,000 commits. */
const CHAIN_PAGES = 20;

const nullish = <T extends z.ZodType>(t: T) => t.nullish();
const pageInfo = z.object({ hasNextPage: z.boolean(), endCursor: nullish(z.string()) });
const link = { oid: z.string(), parents: z.object({ nodes: z.array(z.object({ oid: z.string() })) }) };
const chainResponse = z.object({
  repository: z.object({ object: z.object({ history: z.object({ pageInfo, nodes: z.array(z.object(link)) }) }) }),
});
const historyResponse = z.object({
  repository: z.object({
    url: z.string(),
    defaultBranchRef: nullish(
      z.object({
        target: z.object({
          oid: z.string(),
          recent: z.object({
            totalCount: z.number(),
            pageInfo,
            nodes: z.array(
              z.object({
                ...link,
                messageHeadline: z.string(),
                url: z.string(),
                committedDate: z.string(),
                author: nullish(z.object({ name: nullish(z.string()), user: nullish(z.object({ login: z.string() })) })),
                signature: nullish(z.object({ isValid: z.boolean() })),
                statusCheckRollup: nullish(z.object({ state: z.string() })),
                associatedPullRequests: nullish(
                  z.object({
                    nodes: z.array(
                      z.object({
                        number: z.number(),
                        title: z.string(),
                        url: z.string(),
                        merged: z.boolean(),
                        labels: nullish(z.object({ nodes: z.array(z.object({ name: z.string() })) })),
                      }),
                    ),
                  }),
                ),
              }),
            ),
          }),
        }),
      }),
    ),
  }),
});

const diffFile = z.object({
  filename: z.string(),
  status: z.string(),
  additions: z.number(),
  deletions: z.number(),
  patch: z.string().optional(),
});
const filesOf = z.object({ files: z.array(diffFile).optional() });

const runExtras = z.object({
  workflow_id: z.number(),
  head_sha: z.string(),
  head_commit: nullish(z.object({ message: z.string() })),
  event: z.string(),
  head_repository: nullish(z.object({ id: z.number() })),
});
const runPage = z.object({ workflow_runs: z.array(z.unknown()) });

const alertExtras = z.object({ created_at: z.string(), fixed_at: nullish(z.string()), dismissed_at: nullish(z.string()) });

/** GitHub's reason in a few words. A 403 or 404 means it's off, or the token can't see it. */
const reason = (err: unknown) =>
  err instanceof GitHubError && (err.status === 403 || err.status === 404) ? "switched off, or not readable" : "GitHub didn't answer";

/** `files`: the whole diff, for Claude's brief. It isn't stored. */
export async function fetchRepoRecap(
  auth: GitHubAuth,
  repo: string,
  since: string,
  until: string,
): Promise<{ recap: RepoRecap; files: DiffFile[]; head?: string }> {
  const unread: string[] = [];
  /** One part failing leaves the rest standing, but the page says what is missing. */
  const attempt = async <T>(what: string, work: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      return await work();
    } catch (err) {
      // An answer in a shape we don't know is that repo's problem, not a reason to stop.
      if (!(err instanceof z.ZodError) && isFatal(err)) throw err;
      unread.push(`${what} (${reason(err)})`);
      return otherwise;
    }
  };
  const [code, failures, alerts] = await Promise.all([
    attempt("commits", () => fetchCode(auth, repo, since, unread), undefined),
    attempt("workflow runs", () => fetchFailures(auth, repo, since, until, unread), []),
    attempt("Dependabot alerts", () => fetchAlertChanges(auth, repo, since, unread), []),
  ]);
  const commits = code?.commits ?? [];
  const files = code?.files ?? [];
  const changes = changesFrom(commits);
  return {
    files,
    head: code?.head,
    recap: {
      repo,
      url: code?.url,
      commits: code?.total ?? 0,
      additions: files.reduce((n, f) => n + f.additions, 0),
      deletions: files.reduce((n, f) => n + f.deletions, 0),
      changes: changes.slice(0, CHANGES_KEPT),
      changesInAll: changes.length,
      flags: code ? sortFlags([...flagsIn(files, (path) => fileUrl(repo, code.head, path)), ...flagsOfCommits(commits, code.url)]) : [],
      failures,
      alerts,
      unread,
    },
  };
}

export const fileUrl = (repo: string, sha: string, path: string) =>
  `https://github.com/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;

async function fetchCode(auth: GitHubAuth, repo: string, since: string, unread: string[]) {
  const [owner, name] = repo.split("/");
  const { repository } = historyResponse.parse(await graphql(auth, HISTORY, { owner, name, since }));
  const target = repository.defaultBranchRef?.target;
  if (!target?.recent.nodes.length) return undefined;
  const { nodes, totalCount } = target.recent;
  if (totalCount > nodes.length) unread.push(`${totalCount - nodes.length} older commits (their diff was read)`);
  const commits = nodes.map((c): Commit => {
    const pr = c.associatedPullRequests?.nodes.find((p) => p.merged);
    return {
      oid: c.oid,
      title: c.messageHeadline,
      url: c.url,
      at: c.committedDate,
      author: c.author?.user?.login ?? c.author?.name ?? "unknown",
      signed: c.signature?.isValid ?? false,
      checks: checkState(c.statusCheckRollup?.state),
      pr: pr && { number: pr.number, title: pr.title, url: pr.url, labels: pr.labels?.nodes.map((l) => l.name) ?? [] },
    };
  });

  const parents = new Map(nodes.map((c) => [c.oid, c.parents.nodes[0]?.oid]));
  let { hasNextPage, endCursor } = target.recent.pageInfo;
  for (let page = 1; hasNextPage && page < CHAIN_PAGES; page++) {
    const more = chainResponse.parse(await graphql(auth, CHAIN, { owner, name, head: target.oid, since, after: endCursor }));
    for (const c of more.repository.object.history.nodes) parents.set(c.oid, c.parents.nodes[0]?.oid);
    ({ hasNextPage, endCursor } = more.repository.object.history.pageInfo);
  }
  if (hasNextPage) unread.push(`the diff of commits before the latest ${parents.size}`);
  const base = baseOf(target.oid, parents);
  if (base === target.oid) unread.push("the diff (the latest commit is dated before this period)");
  let files: DiffFile[] = [];
  let url = `${repository.url}/commits`;
  try {
    if (base) {
      url = `${repository.url}/compare/${base}...${target.oid}`;
      files = filesOf.parse(await rest(auth, `/repos/${repo}/compare/${base}...${target.oid}`)).files ?? [];
    } else {
      // A new repo has nothing to compare with, so its commits are read one by one.
      const read = nodes.slice(0, 20);
      const lists = await mapLimit(read, 5, async (c) => filesOf.parse(await rest(auth, `/repos/${repo}/commits/${c.oid}`)).files ?? []);
      files = lists.flat();
      if (totalCount > read.length) unread.push(`the diff of ${totalCount - read.length} commits in this new repo`);
    }
  } catch (err) {
    if (isFatal(err)) throw err;
    unread.push(`the diff (${reason(err)})`);
  }
  const blind = withoutLines(files);
  if (blind.length) {
    const more = blind.length > 3 ? ` and ${blind.length - 3} more` : "";
    unread.push(`the lines of ${blind.slice(0, 3).join(", ")}${more} (GitHub leaves out large and binary files)`);
  }
  if (base && files.length >= COMPARE_FILES) unread.push(`files after the first ${COMPARE_FILES} in the diff`);
  return { commits, total: totalCount, files, url, head: target.oid };
}

async function fetchFailures(auth: GitHubAuth, repo: string, since: string, until: string, unread: string[]) {
  const runs: RecapRun[] = [];
  const created = encodeURIComponent(`${since}..${until}`);
  for (let page = 1; page <= RUN_PAGES; page++) {
    const { workflow_runs: raw } = runPage.parse(
      await rest(auth, `/repos/${repo}/actions/runs?created=${created}&per_page=100&page=${page}`),
    );
    for (const r of raw) {
      const extra = runExtras.parse(r);
      runs.push({
        ...workflowRun.parse(r),
        // A fork's branch can be called main too, and passing there fixes nothing here.
        group: `${extra.workflow_id} ${extra.event} ${extra.head_repository?.id}`,
        sha: extra.head_sha,
        commit: extra.head_commit?.message.split("\n")[0] ?? extra.head_sha.slice(0, 7),
      });
    }
    if (raw.length < 100) break;
    if (page === RUN_PAGES) unread.push(`workflow runs before the latest ${RUN_PAGES * 100}`);
  }
  // Run again and passed: only the attempt before says whether it had failed, and not just been run twice.
  const again = runs.filter((r) => r.state === "passed" && r.attempt > 1);
  await mapLimit(again.slice(0, RERUNS_READ), 5, async (run) => {
    const before = await rest(auth, `/repos/${repo}/actions/runs/${run.id}/attempts/${run.attempt - 1}`);
    run.failedBefore = workflowRun.parse(before).state === "failed";
  });
  if (again.length > RERUNS_READ) unread.push(`whether ${again.length - RERUNS_READ} workflow runs that were run again had failed first`);
  const failures = ciFailures(runs);
  const read = failures.slice(0, FAILURES_READ).map((f) => f.run);
  const jobs = await mapLimit(read, 5, async (run) => {
    // The latest attempt passed, so the failed jobs are in the one before.
    const [found] = await fetchJobs(auth, [run], [], run.failedBefore ? run.attempt - 1 : undefined);
    return { id: run.id, jobs: found?.jobs ?? [] };
  });
  return failures.map(({ run, ...f }) => ({
    ...f,
    failed: (jobs.find((j) => j.id === run.id)?.jobs ?? [])
      .filter((j) => j.state === "failed")
      .map((j) => [j.name, j.steps.find((s) => s.state === "failed")?.name].filter(Boolean).join(": ")),
  }));
}

async function fetchAlertChanges(auth: GitHubAuth, repo: string, since: string, unread: string[]): Promise<AlertChange[]> {
  const raw = z.array(z.unknown()).parse(await rest(auth, `/repos/${repo}/dependabot/alerts?sort=updated&direction=desc&per_page=100`));
  const changes = raw.flatMap((a): AlertChange[] => {
    const { fixed_at, dismissed_at, created_at } = alertExtras.parse(a);
    const at = fixed_at ?? dismissed_at ?? created_at;
    if (at < since) return [];
    const { title, detail, severity, url } = dependabotAlert.parse(a);
    return [{ what: fixed_at ? "fixed" : dismissed_at ? "dismissed" : "opened", title, package: detail, severity, url, at }];
  });
  if (raw.length === 100 && changes.length === 100) unread.push("Dependabot alerts after the first 100");
  return changes;
}
