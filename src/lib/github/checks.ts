// Checks for a token GitHub won't show them to. A fine-grained token can't have the Checks permission, and on private
// repos that hides every result. What it may read instead: the Actions runs, and whether GitHub would merge a pull
// request cleanly, which it only says once every check passed, whoever ran it. What neither settles stays "unknown".

import { z } from "zod";

import type { ChecksState, Issue, PullRequest } from "@/lib/triage";
import { isActive, workflowRun, type WorkflowRun } from "@/lib/workflows";

import { mapLimit, rest, type GitHubAuth } from "./http";

/** Two requests each, out of 5,000 an hour. */
const MAX_PRS = 50;

const runList = z.object({ workflow_runs: z.array(workflowRun) });
const pull = z.object({ head: z.object({ sha: z.string() }), mergeable_state: z.string().nullish() });

/** Failing or under way, by the latest run of each workflow. Undefined when neither: other checks may still say otherwise. */
export function checksFromRuns(runs: WorkflowRun[]): "failing" | "pending" | undefined {
  const latest = new Map<string, WorkflowRun>();
  for (const run of runs) if (run.id > (latest.get(run.name)?.id ?? 0)) latest.set(run.name, run);
  const last = [...latest.values()];
  return last.some((r) => r.state === "failed") ? "failing" : last.some(isActive) ? "pending" : undefined;
}

const runsOn = async (auth: GitHubAuth, repo: string, sha: string) =>
  checksFromRuns(runList.parse(await rest(auth, `/repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`)).workflow_runs);

async function checksOf(auth: GitHubAuth, { repo, number }: PullRequest): Promise<ChecksState> {
  try {
    const { head, mergeable_state } = pull.parse(await rest(auth, `/repos/${repo}/pulls/${number}`));
    // Without Actions either, what GitHub says about merging still counts.
    const ran = await runsOn(auth, repo, head.sha).catch(() => undefined);
    return ran ?? (mergeable_state === "clean" ? "passing" : "unknown");
  } catch {
    return "unknown";
  }
}

const isHidden = (i: PullRequest | Issue): i is PullRequest => i.kind === "pr" && i.checks === "unknown";

/** The same items, with the checks GitHub hid read another way where that works. Costs nothing when none are hidden. */
export async function withHiddenChecks<T extends PullRequest | Issue>(auth: GitHubAuth, items: T[]): Promise<T[]> {
  const hidden = new Map<string, PullRequest>();
  for (const i of items) if (isHidden(i) && hidden.size < MAX_PRS) hidden.set(i.url, i);
  if (!hidden.size) return items;
  const found = new Map(await mapLimit([...hidden.values()], 5, async (pr) => [pr.url, await checksOf(auth, pr)] as const));
  return items.map((i) => (found.has(i.url) ? { ...i, checks: found.get(i.url)! } : i));
}

/** For a commit, such as a default branch's last. */
export const checksOn = (auth: GitHubAuth, repo: string, sha: string): Promise<ChecksState> =>
  runsOn(auth, repo, sha).then(
    (state) => state ?? "unknown",
    () => "unknown" as const,
  );
