// Workflow runs, read repo by repo: GitHub has no list of all of yours. No env reads: the Hub passes the token.

import { z } from "zod";

import { isActive, mergeRuns, workflowRun, type WorkflowReport, type WorkflowRun } from "@/lib/workflows";

import { GitHubError, mapLimit, rest, type GitHubAuth } from "./http";

/** The latest runs of a repo, in any state: one request instead of one per state. */
const RUNS = 30;
/** Runs we know of that are too old for that list, asked for one by one. */
const MAX_LOOKUPS = 10;

const runList = z.object({ workflow_runs: z.array(workflowRun) });

/** Signed out, or out of quota: every other request would fail too. */
const isFatal = (err: unknown) =>
  !(err instanceof GitHubError) || err.status === 401 || err.status === 429 || /rate limit/i.test(err.message);
const isGone = (err: unknown) => err instanceof GitHubError && (err.status === 403 || err.status === 404);

/**
 * What runs in `repos`, and in any other repo that had something running. At most one request per repo
 * and `MAX_LOOKUPS` more. The caller merges it with what webhooks said in the meantime.
 */
export async function fetchRuns(
  auth: GitHubAuth,
  repos: string[],
  known: WorkflowRun[],
): Promise<{ runs: WorkflowRun[]; gone: ReadonlySet<number>; unchecked: string[] }> {
  const active = known.filter(isActive);
  const gone = new Set<number>();
  const unchecked: string[] = [];
  const all = [...new Set([...repos, ...active.map((r) => r.repo)])];
  const lists = await mapLimit(all, 5, async (repo) => {
    try {
      return runList.parse(await rest(auth, `/repos/${repo}/actions/runs?per_page=${RUNS}`)).workflow_runs;
    } catch (err) {
      if (isFatal(err)) throw err;
      unchecked.push(repo);
      // Nothing would ever say that they finished.
      if (isGone(err)) for (const r of active) if (r.repo === repo) gone.add(r.id);
      return [];
    }
  });
  const runs = lists.flat();
  const seen = new Set(runs.map((r) => r.id));
  const missing = active.filter((r) => !seen.has(r.id) && !unchecked.includes(r.repo)).slice(0, MAX_LOOKUPS);
  const found = await mapLimit(missing, 5, async ({ repo, id }) => {
    try {
      return [workflowRun.parse(await rest(auth, `/repos/${repo}/actions/runs/${id}`))];
    } catch (err) {
      if (isFatal(err)) throw err;
      if (isGone(err)) gone.add(id);
      return [];
    }
  });
  return { runs: [...runs, ...found.flat()], gone, unchecked: unchecked.toSorted() };
}

/** `latest`: the runs as stored once GitHub had answered, webhooks included. */
export const toReport = (latest: WorkflowRun[], read: Awaited<ReturnType<typeof fetchRuns>>, fetchedAt: string): WorkflowReport => ({
  runs: mergeRuns(
    latest.filter((r) => !read.gone.has(r.id)),
    read.runs,
  ),
  unchecked: read.unchecked,
  fetchedAt,
});
