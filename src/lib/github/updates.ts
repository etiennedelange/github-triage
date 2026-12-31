// Reads what decides whether a Dependabot pull request is safe to merge, and merges or refreshes it.
// No env reads: the Hub passes the token.

import { z } from "zod";

import { MERGE_METHODS } from "@/lib/actions";
import { judgeUpdate, parseUpdates, type UpdateVerdict } from "@/lib/updates";

import { graphql, rest, write, type GitHubAuth } from "./http";
import { newlyVulnerable } from "./vulnerable";

const pull = z.object({
  state: z.string(),
  draft: z.boolean().nullish(),
  mergeable_state: z.string(),
  user: z.object({ login: z.string(), type: z.string() }).nullable(),
  head: z.object({ sha: z.string() }),
  base: z.object({ ref: z.string(), sha: z.string() }),
});
const login = z.object({ login: z.string().optional() }).nullish();
const COMMITS = 100;
const commits = z.array(
  z.object({
    author: login,
    parents: z.array(z.unknown()),
    commit: z.object({ message: z.string(), verification: z.object({ verified: z.boolean() }).nullish() }),
  }),
);
const checkRuns = z.object({
  total_count: z.number(),
  check_runs: z.array(z.object({ status: z.string(), conclusion: z.string().nullable() })),
});
/** From GraphQL, which tells everyone. REST leaves these out unless the token can write to Contents. */
const RULES_QUERY = `
query UpdateRules($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { viewerPermission mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed }
}`;
const rules = z.object({
  repository: z.object({
    viewerPermission: z.string().nullable(),
    mergeCommitAllowed: z.boolean(),
    squashMergeAllowed: z.boolean(),
    rebaseMergeAllowed: z.boolean(),
  }),
});
const settingsShown = z.object({ allow_squash_merge: z.boolean().optional() }).transform((r) => r.allow_squash_merge !== undefined);
const comparison = z.object({
  merge_base_commit: z.object({ sha: z.string() }),
  total_commits: z.number(),
  commits: z.array(z.object({ author: login })),
});

/** GitHub works out mergeability when first asked. */
const MERGEABLE_RETRY_MS = 1500;

export async function fetchUpdate(auth: GitHubAuth, viewer: string, repo: string, number: number): Promise<UpdateVerdict> {
  const path = `/repos/${repo}`;
  const [owner, name] = repo.split("/");
  const read = async () => pull.parse(await rest(auth, `${path}/pulls/${number}`));
  let pr = await read();
  if (pr.mergeable_state === "unknown" && pr.state === "open") {
    await new Promise((resolve) => setTimeout(resolve, MERGEABLE_RETRY_MS));
    pr = await read();
  }
  const { sha } = pr.head;
  const [made, checks, { repository }, canWrite, since] = await Promise.all([
    rest(auth, `${path}/pulls/${number}/commits?per_page=${COMMITS}`).then((c) => commits.parse(c)),
    rest(auth, `${path}/commits/${sha}/check-runs?per_page=100`).then((c) => checkRuns.parse(c)),
    graphql(auth, RULES_QUERY, { owner, name }).then((r) => rules.parse(r)),
    rest(auth, path).then((r) => settingsShown.parse(r)),
    // What the base branch has that this pull request doesn't.
    rest(auth, `${path}/compare/${sha}...${encodeURIComponent(pr.base.ref)}`).then((c) => comparison.parse(c)),
  ]);
  const vulnerable = await newlyVulnerable(auth, {
    repo,
    number,
    base: pr.base.sha,
    mergeBase: since.merge_base_commit.sha,
    sha,
    updates: made.flatMap((c) => parseUpdates(c.commit.message)),
  });
  const passed = checks.check_runs.filter((c) => c.status === "completed" && c.conclusion === "success").length;
  const ignored = checks.check_runs.filter((c) => c.status === "completed" && ["neutral", "skipped"].includes(c.conclusion ?? "")).length;
  const allowed = { squash: repository.squashMergeAllowed, merge: repository.mergeCommitAllowed, rebase: repository.rebaseMergeAllowed };
  return judgeUpdate({
    viewer,
    author: pr.user?.type === "Bot" ? pr.user.login : "",
    open: pr.state === "open",
    draft: pr.draft ?? false,
    sha,
    mergeState: pr.mergeable_state,
    commits: made.map((c) => ({
      author: c.author?.login ?? null,
      verified: c.commit.verification?.verified ?? false,
      parents: c.parents.length,
      message: c.commit.message,
    })),
    moreCommits: made.length === COMMITS,
    vulnerable,
    // Counted against GitHub's total, so checks that weren't read count as not passed.
    checks: { passed, other: checks.total_count - passed - ignored },
    // Only part of a long comparison is sent; what isn't seen counts as one.
    otherUpdateMerged: since.commits.length < since.total_commits || since.commits.some((c) => c.author?.login === "dependabot[bot]"),
    canPush: ["ADMIN", "MAINTAIN", "WRITE"].includes(repository.viewerPermission ?? ""),
    canWrite,
    // One commit per update, where the repo allows it.
    methods: MERGE_METHODS.filter((m) => allowed[m]).toSorted((a, b) => Number(b === "squash") - Number(a === "squash")),
  });
}

type Step = { repo: string; number: number; sha: string };

/** Judged again, now: it may have changed since you were shown it. */
async function judgeAgain(auth: GitHubAuth, viewer: string, { repo, number, sha }: Step): Promise<UpdateVerdict> {
  const verdict = await fetchUpdate(auth, viewer, repo, number);
  if (verdict.sha !== sha) throw new Error("It changed since you looked, so nothing was done.");
  if (verdict.state === "held") throw new Error(verdict.reason);
  return verdict;
}

export async function mergeUpdate(auth: GitHubAuth, viewer: string, step: Step): Promise<void> {
  const { state, reason, method } = await judgeAgain(auth, viewer, step);
  if (state !== "safe") throw new Error(reason);
  return write(auth, "PUT", `/repos/${step.repo}/pulls/${step.number}/merge`, { sha: step.sha, merge_method: method });
}

/** Puts it on top of what was merged since, so its checks run again. */
export async function refreshUpdate(auth: GitHubAuth, viewer: string, step: Step): Promise<void> {
  const { edited } = await judgeAgain(auth, viewer, step);
  // Dependabot leaves a pull request alone once anyone else has committed to it.
  if (edited) return write(auth, "PUT", `/repos/${step.repo}/pulls/${step.number}/update-branch`, { expected_head_sha: step.sha });
  return write(auth, "POST", `/repos/${step.repo}/issues/${step.number}/comments`, { body: "@dependabot rebase" });
}
