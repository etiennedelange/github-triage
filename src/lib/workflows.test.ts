import { describe, expect, it } from "vite-plus/test";

import {
  duration,
  hasCurrentJobs,
  jobName,
  jobsKey,
  mergeRuns,
  progressOf,
  runsWithJobs,
  shownRuns,
  stepName,
  workflowJob,
  workflowRun,
  type WorkflowRun,
} from "./workflows";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const run = (o: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 1,
  attempt: 1,
  repo: "acme/api",
  name: "CI",
  subject: "main",
  url: "https://github.com/acme/api/actions/runs/1",
  state: "running",
  startedAt: at(5),
  updatedAt: at(5),
  ...o,
});

describe("workflowRun", () => {
  const raw = {
    id: 7,
    run_attempt: 2,
    name: "CI",
    display_title: "Add retries",
    event: "pull_request",
    head_branch: "retries",
    status: "in_progress",
    conclusion: null,
    html_url: "https://github.com/acme/api/actions/runs/7",
    created_at: at(9),
    run_started_at: at(4),
    updated_at: at(3),
    repository: { full_name: "acme/api" },
  };

  it("names the pull request, or else the branch", () => {
    expect(workflowRun.parse(raw)).toMatchObject({ attempt: 2, subject: "Add retries", state: "running", startedAt: at(4) });
    expect(workflowRun.parse({ ...raw, event: "push" }).subject).toBe("retries");
    expect(workflowRun.parse({ ...raw, event: "schedule", head_branch: null }).subject).toBe("Add retries");
  });

  it.each([
    ["requested", null, "queued"],
    ["pending", null, "queued"],
    ["waiting", null, "waiting"],
    ["completed", "action_required", "waiting"],
    ["completed", "timed_out", "failed"],
    ["completed", "skipped", "skipped"],
    ["completed", "success", "passed"],
  ])("reads %s, %s as %s", (status, conclusion, state) => {
    expect(workflowRun.parse({ ...raw, status, conclusion }).state).toBe(state);
  });
});

describe("mergeRuns", () => {
  it("ignores what arrives late, even within the same second", () => {
    const done = [run({ state: "passed", updatedAt: at(1) })];
    expect(mergeRuns(done, [run({ updatedAt: at(1) })], NOW)).toBe(done);
    expect(mergeRuns(done, [run({ updatedAt: at(0) })], NOW)).toBe(done);
    const running = [run()];
    expect(mergeRuns(running, [run({ state: "queued" })], NOW)).toBe(running);
  });

  it("moves a run on, and starts it over when it's rerun", () => {
    const failed = mergeRuns([run()], [run({ state: "failed", updatedAt: at(1) })], NOW);
    expect(failed).toEqual([run({ state: "failed", updatedAt: at(1) })]);
    const again = run({ attempt: 2, state: "queued", updatedAt: at(0) });
    expect(mergeRuns(failed, [again], NOW)).toEqual([again]);
  });

  it("drops what finished over an hour ago, and never adds it", () => {
    const old = run({ state: "passed", updatedAt: at(61) });
    expect(mergeRuns([old], [], NOW)).toEqual([]);
    expect(mergeRuns([], [old], NOW)).toEqual([]);
    const long = run({ updatedAt: at(600) });
    expect(mergeRuns([long], [], NOW)).toEqual([long]);
  });
});

describe("shownRuns", () => {
  it("puts what waits for you first, then the longest running", () => {
    const runs = [
      run({ id: 1, state: "queued" }),
      run({ id: 2, startedAt: at(2) }),
      run({ id: 3, startedAt: at(8) }),
      run({ id: 4, state: "waiting" }),
    ];
    expect(shownRuns(runs, NOW).active.map((r) => r.id)).toEqual([4, 3, 2, 1]);
  });

  it("shows five finished runs, never at the cost of a failure, and no skipped ones", () => {
    const passed = Array.from({ length: 6 }, (_, i) => run({ id: i, state: "passed", updatedAt: at(i + 1) }));
    const runs = [...passed, run({ id: 10, state: "failed", updatedAt: at(50) }), run({ id: 11, state: "skipped", updatedAt: at(0) })];
    expect(shownRuns(runs, NOW).finished.map((r) => r.id)).toEqual([0, 1, 2, 3, 10]);
  });

  it("lets go of a failure once the same workflow runs again there", () => {
    const old = run({ id: 1, branch: "main", state: "failed", startedAt: at(9) });
    const failed = (o: Partial<WorkflowRun>) =>
      shownRuns([old, run({ id: 2, branch: "main", startedAt: at(1), ...o })], NOW).failed.map((r) => r.id);
    expect(failed({ state: "running" })).toEqual([]);
    expect(failed({ state: "passed" })).toEqual([]);
    expect(failed({ state: "failed" })).toEqual([2]);
    expect(failed({ state: "cancelled" })).toEqual([1]);
    expect(failed({ state: "passed", startedAt: at(20) })).toEqual([1]);
    for (const other of [{ name: "Deploy" }, { branch: "fix" }, { repo: "acme/web" }]) expect(failed(other)).toEqual([1]);
  });
});

describe("jobs", () => {
  const step = (name: string, status: string, conclusion: string | null = null) => ({ name, status, conclusion, started_at: at(2) });
  const job = (id: number, status: string, conclusion: string | null, steps: ReturnType<typeof step>[], started_at = at(3)) =>
    workflowJob.parse({ id, name: `job ${id}`, status, conclusion, started_at, html_url: "", steps });
  const done = step("Set up", "completed", "success");

  it("says which step the longest running job is on", () => {
    const jobs = [
      job(1, "completed", "success", [done]),
      job(2, "in_progress", null, [done, step("Late", "in_progress")], at(1)),
      job(3, "in_progress", null, [done, step("Test", "in_progress"), step("Upload", "queued")]),
    ];
    expect(jobs[0].steps).toEqual([]);
    expect(progressOf(run(), jobs)).toMatchObject({ job: { id: 3 }, step: { name: "Test" }, at: { step: 2, of: 3 }, others: 1 });
  });

  it("names the next step or job when it's between two", () => {
    expect(progressOf(run(), [job(1, "in_progress", null, [done, step("Test", "pending")])])).toMatchObject({ step: { name: "Test" } });
    const queued = progressOf(run(), [job(1, "completed", "success", []), job(2, "queued", null, [])]);
    expect(queued).toMatchObject({ job: { id: 2, startedAt: undefined }, step: undefined, at: undefined });
    expect(progressOf(run(), [])).toBeUndefined();
  });

  it("says where a failed run broke, and nothing from before it failed", () => {
    const failed = run({ state: "failed" });
    const jobs = [job(1, "completed", "failure", [done, step("Test", "completed", "failure"), step("Upload", "completed", "skipped")])];
    expect(progressOf(failed, jobs)).toMatchObject({ step: { name: "Test" }, at: { step: 2, of: 3 } });
    expect(progressOf(failed, [job(1, "in_progress", null, [step("Test", "in_progress")])])).toBeUndefined();
    expect(progressOf(run({ state: "passed" }), [job(1, "completed", "success", [])])).toBeUndefined();
  });

  it("reads them again as a run goes on, or once when it changes state", () => {
    const report = (r: WorkflowRun, seconds: number) => ({
      runs: [{ id: r.id, key: jobsKey(r), jobs: [] }],
      fetchedAt: new Date(NOW - seconds * 1000).toISOString(),
    });
    const failed = run({ state: "failed", updatedAt: at(1) });
    expect(hasCurrentJobs(report(run(), 5), [run()], NOW)).toBe(true);
    expect(hasCurrentJobs(report(run(), 9), [run()], NOW)).toBe(false);
    expect(hasCurrentJobs(report(run(), 5), [failed], NOW)).toBe(false);
    expect(hasCurrentJobs(report(failed, 900), [failed], NOW)).toBe(true);
  });

  it("asks about at most ten runs, those under way first", () => {
    const running = Array.from({ length: 9 }, (_, i) => run({ id: i }));
    const rest = (["failed", "waiting", "queued", "passed"] as const).map((state, i) => run({ id: 20 + i, state }));
    expect(runsWithJobs([...rest, ...running], NOW).map((r) => r.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 20]);
  });

  it.each([
    ["Run anthropics/claude-code-action@bbfaf8e1ff9e4b0c4bf0e4f0e4bd6e6b8e2f1d11", "claude-code-action"],
    ["Run github/codeql-action/init@v3", "codeql-action/init"],
    ["Run ./.github/actions/setup", "setup"],
    ["Post Run actions/checkout@v4", "Clean up checkout"],
    ["Run database migrations", "Run database migrations"],
    ["Run ./scripts/deploy.sh", "Run ./scripts/deploy.sh"],
    ["Run npx acme/tool@1", "Run npx acme/tool@1"],
    ["Set up job", "Set up job"],
    ["Run ", "Run "],
    ["Post results", "Post results"],
  ])("calls the step %s %s", (name, said) => {
    expect(stepName(name)).toBe(said);
  });

  it("says a job's name once when its caller has the same", () => {
    expect(jobName("review / review")).toBe("review");
    expect(jobName("checks / test (node 22)")).toBe("checks / test (node 22)");
  });

  it("counts seconds, then minutes, then hours", () => {
    const took = (seconds: number) =>
      duration({ name: "", state: "running", startedAt: new Date(NOW - seconds * 1000).toISOString() }, NOW);
    expect([took(8), took(72), took(3900)]).toEqual(["8s", "1m 12s", "1h 5m"]);
    expect(duration({ name: "", state: "queued" }, NOW)).toBeUndefined();
  });
});
