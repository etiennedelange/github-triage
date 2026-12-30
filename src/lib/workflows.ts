// GitHub Actions runs: what is running, and what just finished. Pure; shared by the Hub and the browser.

import { z } from "zod";

import type { Snapshot } from "./snapshot";

export type WorkflowState = "waiting" | "running" | "queued" | "failed" | "passed" | "cancelled" | "skipped";

export type WorkflowRun = {
  id: number;
  /** Goes up by one each time the run is rerun. */
  attempt: number;
  repo: string;
  name: string;
  /** What it runs on: a pull request's title, else the branch or tag. */
  subject: string;
  url: string;
  state: WorkflowState;
  startedAt: string;
  updatedAt: string;
};

export type WorkflowReport = Snapshot & {
  runs: WorkflowRun[];
  /** Repos GitHub wouldn't show the runs of, so nothing listed for them isn't the same as nothing running. */
  unchecked: string[];
};

const ACTIVE: ReadonlySet<WorkflowState> = new Set(["waiting", "running", "queued"]);
export const isActive = (run: WorkflowRun) => ACTIVE.has(run.state);

function stateOf(status: string | null, conclusion: string | null): WorkflowState {
  if (status === "in_progress") return "running";
  if (status === "waiting") return "waiting";
  // Queued, requested, or pending behind another run in its concurrency group.
  if (status !== "completed") return "queued";
  switch (conclusion) {
    // A first-time contributor's run, held until someone lets it start.
    case "action_required":
      return "waiting";
    case "failure":
    case "timed_out":
    case "startup_failure":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "skipped":
    case "stale":
      return "skipped";
    default:
      return "passed";
  }
}

/** A run as both the webhook and the REST API send it. */
export const workflowRun = z
  .object({
    id: z.number(),
    run_attempt: z.number().optional(),
    name: z.string().nullish(),
    display_title: z.string().nullish(),
    event: z.string(),
    head_branch: z.string().nullish(),
    status: z.string().nullable(),
    conclusion: z.string().nullable(),
    html_url: z.string(),
    created_at: z.string(),
    run_started_at: z.string().nullish(),
    updated_at: z.string(),
    repository: z.object({ full_name: z.string() }),
  })
  .transform((r): WorkflowRun => ({
    id: r.id,
    attempt: r.run_attempt ?? 1,
    repo: r.repository.full_name,
    name: r.name || "Workflow",
    subject: (r.event.startsWith("pull_request") ? r.display_title : r.head_branch) || r.head_branch || r.display_title || "",
    url: r.html_url,
    state: stateOf(r.status, r.conclusion),
    startedAt: r.run_started_at ?? r.created_at,
    updatedAt: r.updated_at,
  }));

/** Webhooks can arrive out of order, and a list GitHub was asked for earlier can land after one. */
function supersedes(next: WorkflowRun, known: WorkflowRun): boolean {
  if (next.attempt !== known.attempt) return next.attempt > known.attempt;
  // An attempt that is over never starts again; times are only to the second, so they can't say so.
  if (isActive(next) !== isActive(known)) return isActive(known);
  if (next.updatedAt !== known.updatedAt) return next.updatedAt > known.updatedAt;
  return next.state === "running" && known.state === "queued";
}

/** How long a finished run is shown, and kept. */
export const FINISHED_MS = 3_600_000;
/** An approval nobody has given in a day isn't news. */
const WAITING_MS = 24 * 3_600_000;

const isCurrent = (run: WorkflowRun, now: number) =>
  run.state === "waiting" ? now - Date.parse(run.updatedAt) < WAITING_MS : isActive(run) || now - Date.parse(run.updatedAt) < FINISHED_MS;

/** The known runs with these changes, without the old ones. The same array if nothing changed. */
export function mergeRuns(known: WorkflowRun[], changes: WorkflowRun[], now = Date.now()): WorkflowRun[] {
  const byId = new Map(known.map((r) => [r.id, r]));
  let changed = false;
  for (const run of changes) {
    const before = byId.get(run.id);
    if (before ? !supersedes(run, before) : !isCurrent(run, now)) continue;
    byId.set(run.id, run);
    changed = true;
  }
  const runs = [...byId.values()].filter((r) => isCurrent(r, now));
  return changed || runs.length !== known.length ? runs : known;
}

const ORDER: Record<WorkflowState, number> = { waiting: 0, running: 1, queued: 2, failed: 3, passed: 3, cancelled: 3, skipped: 3 };
const FINISHED_SHOWN = 5;

/**
 * What to show: everything under way, what waits for you first and then the longest running, and the last few that
 * finished, failures before the rest so that a busy hour doesn't push one out. Runs that were skipped did nothing.
 */
export function shownRuns(runs: WorkflowRun[], now = Date.now()): { active: WorkflowRun[]; finished: WorkflowRun[] } {
  const current = runs.filter((r) => r.state !== "skipped" && isCurrent(r, now));
  const latest = (a: WorkflowRun, b: WorkflowRun) => b.updatedAt.localeCompare(a.updatedAt);
  return {
    active: current.filter(isActive).toSorted((a, b) => ORDER[a.state] - ORDER[b.state] || a.startedAt.localeCompare(b.startedAt)),
    finished: current
      .filter((r) => !isActive(r))
      .toSorted((a, b) => Number(b.state === "failed") - Number(a.state === "failed") || latest(a, b))
      .slice(0, FINISHED_SHOWN)
      .toSorted(latest),
  };
}
