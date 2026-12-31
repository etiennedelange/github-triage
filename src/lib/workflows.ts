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
  /** Missing on runs stored before this was kept. */
  branch?: string;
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

export type WorkflowStep = { name: string; state: WorkflowState; startedAt?: string; finishedAt?: string };
export type WorkflowJob = WorkflowStep & {
  id: number;
  url: string;
  /** Only while it runs, or if it failed: nobody asks which step a passed job is on. */
  steps: WorkflowStep[];
};
/** `key`: the state of the run they were read for (see `jobsKey`). */
export type RunJobs = { id: number; key: string; jobs: WorkflowJob[] };
export type WorkflowJobsReport = Snapshot & { runs: RunJobs[] };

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
    branch: r.head_branch ?? undefined,
    url: r.html_url,
    state: stateOf(r.status, r.conclusion),
    startedAt: r.run_started_at ?? r.created_at,
    updatedAt: r.updated_at,
  }));

const stepFields = {
  name: z.string(),
  status: z.string().nullable(),
  conclusion: z.string().nullable(),
  started_at: z.string().nullish(),
  completed_at: z.string().nullish(),
};
const toStep = (s: z.infer<z.ZodObject<typeof stepFields>>): WorkflowStep => {
  const state = stateOf(s.status, s.conclusion);
  // GitHub gives a job that is still queued a start: when it was created.
  return { name: s.name, state, startedAt: (state !== "queued" && s.started_at) || undefined, finishedAt: s.completed_at ?? undefined };
};

/** A job as the REST API sends it. */
export const workflowJob = z
  .object({ ...stepFields, id: z.number(), html_url: z.string().nullish(), steps: z.array(z.object(stepFields)).nullish() })
  .transform((j): WorkflowJob => {
    const job = toStep(j);
    const steps = job.state === "running" || job.state === "failed" ? (j.steps ?? []).map(toStep) : [];
    return { ...job, id: j.id, url: j.html_url ?? "", steps };
  });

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

/** Whether the same workflow has started again on the same thing: that run now says how it stands. */
const isReplaced = (run: WorkflowRun, runs: WorkflowRun[]) =>
  runs.some(
    (r) =>
      r.repo === run.repo &&
      r.name === run.name &&
      r.branch === run.branch &&
      r.subject === run.subject &&
      r.startedAt > run.startedAt &&
      // These say nothing about whether it works now.
      r.state !== "cancelled" &&
      r.state !== "skipped",
  );

/**
 * What to show: everything under way, what waits for you first and then the longest running, and the last few that
 * finished, failures before the rest so that a busy hour doesn't push one out. `failed` are those of them that still
 * stand: not run again since. Runs that were skipped did nothing.
 */
export function shownRuns(
  runs: WorkflowRun[],
  now = Date.now(),
): { active: WorkflowRun[]; finished: WorkflowRun[]; failed: WorkflowRun[] } {
  const current = runs.filter((r) => r.state !== "skipped" && isCurrent(r, now));
  const latest = (a: WorkflowRun, b: WorkflowRun) => b.updatedAt.localeCompare(a.updatedAt);
  const stands = (r: WorkflowRun) => r.state === "failed" && !isReplaced(r, current);
  const finished = current
    .filter((r) => !isActive(r))
    .toSorted((a, b) => Number(stands(b)) - Number(stands(a)) || latest(a, b))
    .slice(0, FINISHED_SHOWN)
    .toSorted(latest);
  return {
    active: current.filter(isActive).toSorted((a, b) => ORDER[a.state] - ORDER[b.state] || a.startedAt.localeCompare(b.startedAt)),
    finished,
    failed: finished.filter(stands),
  };
}

/** One request each, every few seconds. */
const MAX_WITH_JOBS = 10;

/** The shown runs whose jobs say something: where a running one is, what a held one waits for, where a failed one broke. */
export function runsWithJobs(runs: WorkflowRun[], now = Date.now()): WorkflowRun[] {
  const { active, finished } = shownRuns(runs, now);
  const of = (list: WorkflowRun[], state: WorkflowState) => list.filter((r) => r.state === state);
  return [...of(active, "running"), ...of(finished, "failed"), ...of(active, "waiting")].slice(0, MAX_WITH_JOBS);
}

/** Changes when a run's jobs must be read again. While it runs they change all the time, so then age decides. */
export const jobsKey = (run: WorkflowRun) => [run.id, run.attempt, run.state, run.state === "running" ? "" : run.updatedAt].join(" ");

/** Longer with many running, so that watching never takes more than 1,800 of GitHub's 5,000 requests an hour. */
const jobsMaxAge = (running: number) => Math.max(8_000, running * 2_000);

/** Whether the jobs as read will do for these runs. */
export function hasCurrentJobs(report: WorkflowJobsReport, runs: WorkflowRun[], now = Date.now()): boolean {
  const known = new Set(report.runs.map((r) => r.key));
  const running = runs.filter((r) => r.state === "running").length;
  return runs.every((r) => known.has(jobsKey(r))) && (!running || now - Date.parse(report.fetchedAt) < jobsMaxAge(running));
}

export type Progress = {
  job: WorkflowJob;
  step?: WorkflowStep;
  /** Which step that is, of how many. */
  at?: { step: number; of: number };
  /** Other jobs in the same state. */
  others: number;
};

/** The job and step a run is on, broke at, or is held before. Undefined if its jobs don't say. */
export function progressOf(run: WorkflowRun, jobs: WorkflowJob[]): Progress | undefined {
  // Between two jobs nothing runs: the next one waits for a runner.
  const states: WorkflowState[] =
    run.state === "running" ? ["running", "waiting", "queued"] : run.state === "failed" || run.state === "waiting" ? [run.state] : [];
  const state = states.find((s) => jobs.some((j) => j.state === s));
  if (!state) return undefined;
  const same = jobs.filter((j) => j.state === state).toSorted((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""));
  const [job] = same;
  let index = job.steps.findIndex((s) => s.state === state);
  // Between two steps: the one about to start.
  if (index < 0 && state === "running") index = job.steps.findIndex((s) => s.state === "queued");
  return {
    job,
    step: job.steps[index],
    at: index < 0 ? undefined : { step: index + 1, of: job.steps.length },
    others: same.length - 1,
  };
}

/** `owner/action@version`, `owner/repo/path@version`, or an action in the repo itself. */
const ACTION = /^(?:[\w.-]+\/([\w./-]+)@\S+|\.\/\.github\/(?:actions\/)?([\w./-]+))$/;

/**
 * A step as you'd say it. GitHub names an action without a name after its owner and the hash it's pinned to, and as
 * "Post Run" for what it does once the job is over. Any other name stays: "Run the tests" may be someone's own words.
 */
export function stepName(name: string): string {
  const [, post, code = ""] = name.match(/^(Post )?Run (.+)$/) ?? [];
  const [, theirs, own] = code.match(ACTION) ?? [];
  const action = theirs ?? own;
  if (!action) return name;
  return post ? `Clean up ${action}` : action;
}

/** A job in a reusable workflow is "caller / job"; often both are called the same. */
export const jobName = (name: string) =>
  name
    .split(" / ")
    .filter((part, i, all) => part !== all[i - 1])
    .join(" / ");

/** How long a job or step took, or has taken by `now`. Undefined if it hasn't started, or did nothing. */
export function duration({ state, startedAt, finishedAt }: WorkflowStep, now: number): string | undefined {
  if (!startedAt || state === "skipped" || state === "waiting") return undefined;
  const seconds = Math.max(0, Math.round(((finishedAt ? Date.parse(finishedAt) : now) - Date.parse(startedAt)) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
