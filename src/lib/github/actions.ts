// The writes behind the dashboard's buttons. No env reads: the Hub passes the token.

import { z } from "zod";

import type { ActionRequest } from "@/lib/actions";

import { rest, write, type GitHubAuth } from "./http";
import { SCANNERS } from "./security";
import { mergeUpdate, refreshUpdate } from "./updates";

const pullHead = z.object({ head: z.object({ sha: z.string() }) });
const runs = z.object({
  workflow_runs: z.array(z.object({ id: z.number(), status: z.string().nullable(), conclusion: z.string().nullable() })),
});
const branchHead = z.object({
  commit: z.object({ sha: z.string(), commit: z.object({ committer: z.object({ date: z.string() }).nullable() }) }),
});

const FAILED = new Set(["failure", "timed_out", "cancelled", "startup_failure"]);
const refPath = (name: string) => name.split("/").map(encodeURIComponent).join("/");

/** `viewer`: who "assign to me" is. Resolves once GitHub has accepted it. */
export async function performAction(auth: GitHubAuth, viewer: string, action: ActionRequest): Promise<void> {
  const repo = `/repos/${action.repo}`;
  switch (action.type) {
    case "approve":
    case "request-changes":
      return write(auth, "POST", `${repo}/pulls/${action.number}/reviews`, {
        event: action.type === "approve" ? "APPROVE" : "REQUEST_CHANGES",
        commit_id: action.sha,
        body: action.body || undefined,
      });
    case "comment":
      return write(auth, "POST", `${repo}/issues/${action.number}/comments`, { body: action.body });
    case "merge":
      return write(auth, "PUT", `${repo}/pulls/${action.number}/merge`, { sha: action.sha, merge_method: action.method });
    case "merge-update":
      return mergeUpdate(auth, viewer, action);
    case "refresh-update":
      return refreshUpdate(auth, viewer, action);
    case "rerun":
      return rerunFailed(auth, action.repo, action.number);
    case "assign": {
      const login = action.login ?? viewer;
      const updated = z
        .object({ assignees: z.array(z.object({ login: z.string() })) })
        .parse(await write(auth, "POST", `${repo}/issues/${action.number}/assignees`, { assignees: [login] }));
      // GitHub answers 201 and quietly leaves out anyone it can't assign.
      if (!updated.assignees.some((a) => a.login.toLowerCase() === login.toLowerCase()))
        throw new Error(`GitHub can't assign ${login} in ${action.repo}: they need access to the repo.`);
      return;
    }
    case "delete-branch":
    case "archive-branch": {
      const { commit } = branchHead.parse(await rest(auth, `${repo}/branches/${refPath(action.branch)}`));
      if (Date.parse(commit.commit.committer?.date ?? "") !== Date.parse(action.committedAt))
        throw new Error(`${action.branch} has new commits since this list loaded, so it wasn't deleted. Refresh to see them.`);
      if (action.type === "archive-branch")
        await write(auth, "POST", `${repo}/git/refs`, { ref: `refs/tags/archive/${action.branch}`, sha: commit.sha });
      return write(auth, "DELETE", `${repo}/git/refs/heads/${refPath(action.branch)}`);
    }
    case "dismiss-alert":
      return write(
        auth,
        "PATCH",
        `${repo}/${SCANNERS[action.source].path}/${action.number}`,
        action.source === "secret-scanning"
          ? { state: "resolved", resolution: action.reason }
          : { state: "dismissed", dismissed_reason: action.reason },
      );
  }
}

/** Reruns the failed jobs of the PR's latest commit. Only GitHub Actions can be rerun from here. */
async function rerunFailed(auth: GitHubAuth, repo: string, number: number): Promise<void> {
  const { head } = pullHead.parse(await rest(auth, `/repos/${repo}/pulls/${number}`));
  const found = runs.parse(await rest(auth, `/repos/${repo}/actions/runs?head_sha=${head.sha}&per_page=100`)).workflow_runs;
  const failed = found.filter((r) => r.status === "completed" && FAILED.has(r.conclusion ?? ""));
  if (!failed.length) throw new Error("No failed GitHub Actions runs on the latest commit. Rerun other checks where they ran.");
  for (const run of failed) await write(auth, "POST", `/repos/${repo}/actions/runs/${run.id}/rerun-failed-jobs`);
}

/** Who can be assigned in a repo (the first 100), for suggestions. */
export async function fetchAssignees(auth: GitHubAuth, repo: string): Promise<string[]> {
  return z
    .array(z.object({ login: z.string() }))
    .parse(await rest(auth, `/repos/${repo}/assignees?per_page=100`))
    .map((u) => u.login);
}
