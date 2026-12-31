// What the dashboard can change on GitHub: the requests the browser sends, checked by the Worker,
// and what each one needs. Shared by both sides; the calls themselves are in github/actions.ts.

import { z } from "zod";

import type { InboxSection, Issue, PullRequest } from "./triage";

export const repoName = z
  .string()
  .regex(/^[\w.-]+\/[\w.-]+$/)
  // "." and ".." would climb out of /repos/ in the API path.
  .refine((r) => r.split("/").every((part) => !/^\.+$/.test(part)), "Not a repository");

const subject = { repo: repoName, number: z.number().int().positive() };
const sha = z.string().regex(/^[0-9a-f]{40}$/);
const text = z.string().trim().max(10_000);

export const MERGE_METHODS = ["merge", "squash", "rebase"] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];

/** GitHub's own values, per scanner. */
export const DISMISS_REASONS = {
  dependabot: {
    tolerable_risk: "The risk is tolerable",
    not_used: "The vulnerable code isn't used",
    inaccurate: "The alert is inaccurate",
    fix_started: "A fix has been started",
    no_bandwidth: "No time to fix it",
  },
  "code-scanning": { "false positive": "False positive", "won't fix": "Won't fix", "used in tests": "Used in tests" },
  "secret-scanning": {
    revoked: "The secret was revoked",
    false_positive: "False positive",
    used_in_tests: "Used in tests",
    wont_fix: "Won't fix",
  },
} as const;

/** `url` is only how the lists know the alert, to take it out of them. */
const dismissal = <S extends keyof typeof DISMISS_REASONS>(source: S) =>
  z.object({
    type: z.literal("dismiss-alert"),
    ...subject,
    url: z.url(),
    source: z.literal(source),
    reason: z.enum(Object.keys(DISMISS_REASONS[source]) as [string, ...string[]]),
  });

/** The branch, and its last commit's time as you saw it: nothing is deleted if someone pushed since. */
const branch = { repo: repoName, branch: z.string().min(1).max(255), committedAt: z.string() };

export const actionRequest = z.union([
  /** `sha`: the commit you looked at, so a push in between isn't approved or merged unseen. */
  z.object({ type: z.literal("approve"), ...subject, sha: sha.optional(), body: text.optional() }),
  z.object({ type: z.literal("request-changes"), ...subject, sha: sha.optional(), body: text.min(1) }),
  z.object({ type: z.literal("comment"), ...subject, body: text.min(1) }),
  z.object({ type: z.literal("merge"), ...subject, sha, method: z.enum(MERGE_METHODS) }),
  /** A Dependabot update judged safe, and judged again before it's merged. The Worker picks the method. */
  z.object({ type: z.literal("merge-update"), ...subject, sha }),
  /** Puts an update on top of what was merged since, so its checks run again. */
  z.object({ type: z.literal("refresh-update"), ...subject, sha }),
  z.object({ type: z.literal("rerun"), ...subject }),
  /** Without a login: to you. */
  z.object({
    type: z.literal("assign"),
    ...subject,
    login: z
      .string()
      .regex(/^[\w-]{1,100}(\[bot\])?$/)
      .optional(),
  }),
  z.object({ type: z.literal("delete-branch"), ...branch }),
  /** Tags the last commit as archive/<branch>, then deletes the branch. */
  z.object({ type: z.literal("archive-branch"), ...branch }),
  dismissal("dependabot"),
  dismissal("code-scanning"),
  dismissal("secret-scanning"),
]);
export type ActionRequest = z.output<typeof actionRequest>;
export type ActionType = ActionRequest["type"];

/** What changed, so the tab that asked shows it at once, with or without its live connection. */
export type ActionEffect = {
  at: number;
  /** The item as GitHub now has it, and the lists it belongs in. Null: gone. */
  item?: { url: string; item: PullRequest | Issue | null; sections: InboxSection[] };
  alertGone?: string;
  branches?: boolean;
};

/** The write permission each action needs: a GitHub App's or fine-grained token's name for it, and the classic scope. */
export const PERMISSION: Record<ActionType, { name: string; scope: string }> = {
  approve: { name: "Pull requests", scope: "repo" },
  "request-changes": { name: "Pull requests", scope: "repo" },
  comment: { name: "Issues and Pull requests", scope: "repo" },
  merge: { name: "Contents", scope: "repo" },
  "merge-update": { name: "Contents (and Workflows, if it changes one)", scope: "repo" },
  "refresh-update": { name: "Pull requests", scope: "repo" },
  rerun: { name: "Actions", scope: "repo" },
  assign: { name: "Issues", scope: "repo" },
  "delete-branch": { name: "Contents", scope: "repo" },
  "archive-branch": { name: "Contents", scope: "repo" },
  "dismiss-alert": { name: "Dependabot, Code scanning and Secret scanning alerts", scope: "security_events" },
};

/** GitHub's refusal, in words that say what to do about it. */
export function explainFailure(type: ActionType, error: { message: string; status?: number }): string {
  const { name, scope } = PERMISSION[type];
  if (error.status === 403 || error.status === 404) {
    return `GitHub refused (${error.message}). This needs write access to ${name} (classic token: ${scope}), and to the repo.`;
  }
  if ((type === "merge" || type === "merge-update") && error.status === 409)
    return "New commits were pushed since you looked. Review them, then merge.";
  return error.message;
}
