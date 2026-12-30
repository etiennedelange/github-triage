// Reduce a GitHub webhook to the smallest thing that changed. Pure; no I/O.

import { z } from "zod";

import { CLAUDE_BOT, claudeBranchIssue, type ClaudeSignal } from "@/lib/claude";
import type { ActivityEvent } from "@/lib/github/activity";
import { workflowRun, type WorkflowRun } from "@/lib/workflows";
import { codeScanningAlert, dependabotAlert, secretScanningAlert, type AlertSource, type SecurityAlert } from "@/lib/triage";

/** A PR or issue to refetch, as "owner/name#number". */
export type SubjectKey = `${string}#${number}`;
export const subjectKey = (repo: string, number: number): SubjectKey => `${repo}#${number}`;

export type Change =
  | { kind: "subject"; key: SubjectKey }
  /** The default branch moved: every open PR's mergeability may have changed. */
  | { kind: "repo-prs"; repo: string }
  /** Checks finished on the default branch, or it moved. */
  | { kind: "default-branch"; repo: string }
  /** Checks finished on a PR GitHub doesn't name, such as one from a fork. */
  | { kind: "repo-checks"; repo: string }
  /** A repo came, went or was renamed: the lists and your repos may have changed. */
  | { kind: "repos" }
  | { kind: "alert"; alert: SecurityAlert }
  | { kind: "alert-gone"; url: string }
  /** The payload's alert didn't match our schema: fetch that one alert over REST instead. */
  | { kind: "alert-refetch"; repo: string; source: AlertSource; number: number }
  /** Deleted, archived or removed from the installation: drop its security alerts. */
  | { kind: "repo-gone"; repo: string }
  /** Someone starred or unstarred one of your repos. */
  | { kind: "star"; starred: boolean; star: Extract<ActivityEvent, { kind: "star" }> }
  /** A branch was pushed, deleted, or its PR closed: the repo's stale branches may have changed. */
  | { kind: "branches"; repo: string }
  /** Progress on a "Fix with Claude" run; ignored unless we started one for that issue. */
  | { kind: "claude"; signal: ClaudeSignal }
  /** A workflow run was requested, started or finished. */
  | { kind: "workflow"; run: WorkflowRun }
  /** The installation's repo set changed: only a full refetch can tell what's visible now. */
  | { kind: "resync" };

const repoOf = (p: Payload) => p.repository?.full_name;

const payload = z.looseObject({
  action: z.string().optional(),
  ref: z.string().optional(),
  deleted: z.boolean().optional(),
  repository: z.looseObject({ full_name: z.string(), default_branch: z.string().optional() }).optional(),
  pull_request: z
    .looseObject({ number: z.number(), html_url: z.string().optional(), head: z.looseObject({ ref: z.string() }).optional() })
    .optional(),
  issue: z.looseObject({ number: z.number() }).optional(),
  check_suite: z
    .looseObject({ head_branch: z.string().nullish(), pull_requests: z.array(z.looseObject({ number: z.number() })) })
    .optional(),
  /** Parsed on its own: a run that doesn't match must not cost us the rest of the event. */
  workflow_run: z.unknown().optional(),
  state: z.string().optional(),
  branches: z.array(z.looseObject({ name: z.string() })).optional(),
  alert: z.looseObject({ number: z.number(), html_url: z.string() }).optional(),
  repositories_removed: z.array(z.looseObject({ full_name: z.string() })).optional(),
  sender: z.looseObject({ login: z.string(), avatar_url: z.string(), html_url: z.string() }).optional(),
  starred_at: z.string().nullish(),
});
type Payload = z.infer<typeof payload>;

const ALERTS = {
  dependabot_alert: {
    source: "dependabot",
    schema: dependabotAlert,
    open: ["created", "reopened", "reintroduced", "auto_reopened"],
    closed: ["fixed", "dismissed", "auto_dismissed"],
  },
  code_scanning_alert: {
    source: "code-scanning",
    schema: codeScanningAlert,
    open: ["created", "reopened", "reopened_by_user", "appeared_in_branch"],
    closed: ["fixed", "closed_by_user"],
  },
  secret_scanning_alert: {
    source: "secret-scanning",
    schema: secretScanningAlert,
    open: ["created", "reopened", "publicly_leaked", "validated"],
    closed: ["resolved"],
  },
} as const satisfies Record<string, { source: AlertSource; schema: z.ZodType; open: string[]; closed: string[] }>;

export function changesFor(event: string, raw: unknown): Change[] {
  const parsed = payload.safeParse(raw);
  if (!parsed.success) return [];
  const p = parsed.data;
  const repo = repoOf(p);

  switch (event) {
    case "pull_request":
    case "pull_request_review": {
      if (!repo || !p.pull_request) return [];
      const out: Change[] = [{ kind: "subject", key: subjectKey(repo, p.pull_request.number) }];
      if (event === "pull_request" && ["closed", "reopened"].includes(p.action ?? "")) out.push({ kind: "branches", repo });
      const issue = event === "pull_request" && p.action === "opened" && claudeBranchIssue(p.pull_request.head?.ref ?? "");
      if (issue && p.pull_request.html_url)
        out.push({ kind: "claude", signal: { kind: "pr", repo, number: issue, url: p.pull_request.html_url } });
      return out;
    }

    // issue_comment fires for PR conversation comments too; the number is shared.
    case "issues":
    case "issue_comment": {
      if (!repo || !p.issue) return [];
      const out: Change[] = [{ kind: "subject", key: subjectKey(repo, p.issue.number) }];
      // The Action posts a tracking comment when it starts, then edits it as it goes.
      if (event === "issue_comment" && p.sender?.login === CLAUDE_BOT && p.action !== "deleted") {
        out.push({ kind: "claude", signal: { kind: "working", repo, number: p.issue.number } });
      }
      return out;
    }

    case "check_suite": {
      if (p.action !== "completed" || !repo || !p.check_suite) return [];
      const { head_branch: branch, pull_requests: prs } = p.check_suite;
      const out: Change[] = prs.map((pr) => ({ kind: "subject", key: subjectKey(repo, pr.number) }));
      if (branch && branch === p.repository?.default_branch) out.push({ kind: "default-branch", repo });
      // GitHub names neither the branch nor the PR when the push was to a fork.
      else if (!branch && !prs.length) out.push({ kind: "repo-checks", repo });
      return out;
    }

    // Needs the App subscribed to Workflow run events. It carries the whole run, so nothing is read back.
    case "workflow_run": {
      const run = workflowRun.safeParse(p.workflow_run);
      return run.success ? [{ kind: "workflow", run: run.data }] : [];
    }

    // Needs the App subscribed to Status events: the older API that some CI services still use.
    case "status": {
      if (!repo || p.state === "pending") return [];
      const onDefault = p.branches?.some((b) => b.name === p.repository?.default_branch);
      return [{ kind: onDefault ? "default-branch" : "repo-checks", repo }];
    }

    case "push": {
      if (!repo) return [];
      if (p.repository?.default_branch && p.ref === `refs/heads/${p.repository.default_branch}`) {
        return [
          { kind: "repo-prs", repo },
          { kind: "default-branch", repo },
        ];
      }
      const branch = p.ref?.replace(/^refs\/heads\//, "") ?? "";
      const issue = !p.deleted && claudeBranchIssue(branch);
      const out: Change[] = [{ kind: "branches", repo }];
      if (issue) out.push({ kind: "claude", signal: { kind: "branch", repo, number: issue, branch } });
      return out;
    }

    // Needs the App subscribed to Repository events. Scans skip archived repos too.
    case "repository":
      if (repo && ["deleted", "archived"].includes(p.action ?? "")) return [{ kind: "repo-gone", repo }, { kind: "repos" }];
      return ["created", "unarchived", "renamed", "transferred"].includes(p.action ?? "") ? [{ kind: "repos" }] : [];

    // Needs the App subscribed to Star events. Follows have no webhook; they're polled.
    case "star": {
      if (!repo || !p.sender || (p.action !== "created" && p.action !== "deleted")) return [];
      const user = { login: p.sender.login, avatarUrl: p.sender.avatar_url, url: p.sender.html_url };
      // An unstar has no starred_at; its time only matters for ordering, which it leaves.
      const star = { kind: "star", at: p.starred_at ?? new Date().toISOString(), user, repo } as const;
      return [{ kind: "star", starred: p.action === "created", star }];
    }

    case "installation":
      return [{ kind: "resync" }];
    case "installation_repositories":
      return [...(p.repositories_removed ?? []).map((r) => ({ kind: "repo-gone", repo: r.full_name }) as const), { kind: "resync" }];

    case "dependabot_alert":
    case "code_scanning_alert":
    case "secret_scanning_alert": {
      const spec = ALERTS[event];
      if (!repo || !p.alert || !p.action) return [];
      if ((spec.closed as readonly string[]).includes(p.action)) return [{ kind: "alert-gone", url: p.alert.html_url }];
      if (!(spec.open as readonly string[]).includes(p.action)) return [];
      const alert = spec.schema.safeParse(p.alert);
      return alert.success
        ? [{ kind: "alert", alert: { ...alert.data, repo } as SecurityAlert }]
        : [{ kind: "alert-refetch", repo, source: spec.source, number: p.alert.number }];
    }

    default:
      return [];
  }
}
