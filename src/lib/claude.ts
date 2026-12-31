// "Fix with Claude": an @claude comment on an issue, answered by the Claude GitHub Action
// (anthropics/claude-code-action) if the repo has its workflow. Pure; shared by the Hub and
// the browser.

/** How far a run has got, in order. A run only moves forward. */
export const CLAUDE_STATES = ["requested", "working", "branch", "pr"] as const;
export type ClaudeState = (typeof CLAUDE_STATES)[number];

export type ClaudeRun = {
  repo: string;
  number: number;
  state: ClaudeState;
  requestedAt: string;
  updatedAt: string;
  /** Our @claude comment. */
  commentUrl: string;
  /** The Action's branch, once pushed. */
  branch?: string;
  prUrl?: string;
  /** Last time the Hub asked GitHub directly, for runs webhooks can't advance (local mode, missed deliveries). */
  checkedAt?: string;
};

/** Runs by "owner/name#number", as the Hub stores them and `/api/claude` returns them. */
export type ClaudeRuns = Record<string, ClaudeRun>;

export type ClaudeSignal =
  /** The Action's tracking comment appeared: it picked up the request. */
  | { kind: "working"; repo: string; number: number }
  | { kind: "branch"; repo: string; number: number; branch: string }
  | { kind: "pr"; repo: string; number: number; url: string };

export const claudeKey = (repo: string, number: number) => `${repo.toLowerCase()}#${number}`;

/** The login the Action comments as when it runs as the Claude GitHub App. */
export const CLAUDE_BOT = "claude[bot]";

/** The Action names issue branches `claude/issue-<n>-<timestamp>` (its default `branch_prefix`). */
export function claudeBranchIssue(branch: string): number | undefined {
  const m = /^claude\/issue-(\d+)-/.exec(branch);
  return m ? Number(m[1]) : undefined;
}

/**
 * When the Action created the branch, from its `YYYYMMDD-HHMM` suffix: the runner's clock, which
 * is UTC on GitHub-hosted runners. Epoch ms, or undefined for a name that doesn't follow it.
 */
export function claudeBranchTime(branch: string): number | undefined {
  const m = /-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})$/.exec(branch);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : undefined;
}

/**
 * The newest of an issue's Claude branches that the Action made for this run, not an earlier
 * one: created no earlier than the minute the run was requested.
 */
export function branchForRun(run: ClaudeRun, branches: string[]): string | undefined {
  const since = Math.floor(Date.parse(run.requestedAt) / 60_000) * 60_000;
  return branches
    .filter((b) => claudeBranchIssue(b) === run.number && (claudeBranchTime(b) ?? -Infinity) >= since)
    .toSorted()
    .at(-1);
}

/** Runs still worth asking GitHub about: not at a PR yet, and requested within the last day. */
export const isActiveRun = (run: ClaudeRun, now = Date.now()) => run.state !== "pr" && now - Date.parse(run.requestedAt) < 86_400_000;

/** A workflow file that runs the Action. */
export const usesClaudeAction = (workflow: string) => /\buses:\s*["']?anthropics\/claude-code-action@/.test(workflow);

/** The Action's default trigger phrase; it ignores comments without it. */
export const TRIGGER = "@claude";

export const defaultPrompt = (title: string) =>
  `${TRIGGER} Please fix this issue ("${title}") and push a branch with the change. Keep the change focused and add a test if the repo has them.`;

/** Apply a webhook signal to the run it belongs to; unknown runs and backward steps are ignored. */
export function advanceRun(runs: ClaudeRuns, signal: ClaudeSignal, now: string): ClaudeRuns {
  const key = claudeKey(signal.repo, signal.number);
  const run = runs[key];
  if (!run || CLAUDE_STATES.indexOf(signal.kind) < CLAUDE_STATES.indexOf(run.state)) return runs;
  const next: ClaudeRun = { ...run, state: signal.kind, updatedAt: now };
  if (signal.kind === "branch") next.branch = signal.branch;
  if (signal.kind === "pr") next.prUrl = signal.url;
  return { ...runs, [key]: next };
}

/** Runs are kept this long after their last change, then dropped. */
export const CLAUDE_RUN_TTL_MS = 14 * 86_400_000;

export function pruneRuns(runs: ClaudeRuns, now = Date.now()): ClaudeRuns {
  return Object.fromEntries(Object.entries(runs).filter(([, r]) => now - Date.parse(r.updatedAt) < CLAUDE_RUN_TTL_MS));
}

// ---------- @claude on a PR or issue, from its comments ----------

/** A comment as rows get it; `author` has REST's "[bot]" suffix for bots. */
export type ItemComment = {
  author: string;
  bot: boolean;
  url: string;
  createdAt: string;
  updatedAt: string;
  body: string;
};

/** Where an @claude request on an item has got, from the Action's tracking comment. */
export type ClaudeStatus = {
  state: "asked" | "working" | "done" | "error";
  url: string;
  at: string;
};

/**
 * A tracking comment still being worked on: its first text, or the "View job run" link the Action
 * keeps on it through every edit. The finished comment links "View job" instead.
 */
const IN_PROGRESS = /\bClaude Code is working\b|\bView job run\b/;

/**
 * The newest @claude request among `comments` (oldest first) and the Action's answer to it.
 * The Action posts one tracking comment per request and edits it as it goes, ending with
 * "Claude finished…" or "Claude encountered an error…". Workflows that give the Action a prompt
 * post a plain comment instead, once they're done. Covers requests made anywhere,
 * not just from this app, e.g. "@claude review" typed on GitHub.
 */
export function claudeStatus(comments: ItemComment[]): ClaudeStatus | undefined {
  const ask = comments.findLast((c) => !c.bot && c.body.includes(TRIGGER));
  const reply = comments.findLast((c) => c.author === CLAUDE_BOT && (!ask || c.createdAt >= ask.createdAt));
  if (reply) {
    const state = /\bClaude finished\b/.test(reply.body)
      ? "done"
      : /\bClaude encountered an error\b/.test(reply.body)
        ? "error"
        : IN_PROGRESS.test(reply.body)
          ? "working"
          : "done";
    return { state, url: reply.url, at: reply.updatedAt };
  }
  return ask && { state: "asked", url: ask.url, at: ask.createdAt };
}

/** Where the row's status pill links: the PR, else a compare view of the branch, else our comment. */
export function runLink(run: ClaudeRun): string {
  if (run.prUrl) return run.prUrl;
  // The comment's origin, so GitHub Enterprise hosts work too.
  if (run.branch)
    return `${new URL(run.commentUrl).origin}/${run.repo}/compare/${run.branch.split("/").map(encodeURIComponent).join("/")}?expand=1`;
  return run.commentUrl;
}
