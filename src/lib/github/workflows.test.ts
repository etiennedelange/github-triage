import { describe, expect, it } from "vite-plus/test";

import { jobsKey, type WorkflowRun } from "@/lib/workflows";

import { fetchJobs, fetchRuns, toReport } from "./workflows";

const now = new Date().toISOString();
const raw = (repo: string, id: number, status = "in_progress") => ({
  id,
  name: "CI",
  event: "push",
  head_branch: "main",
  status,
  conclusion: status === "completed" ? "success" : null,
  html_url: `https://github.com/${repo}/actions/runs/${id}`,
  created_at: now,
  updated_at: now,
  repository: { full_name: repo },
});
const known = (repo: string, id: number): WorkflowRun => ({
  id,
  attempt: 1,
  repo,
  name: "CI",
  subject: "main",
  url: "",
  state: "running",
  startedAt: now,
  updatedAt: now,
});

/** A number is a refusal with that status. */
const github = (answers: Record<string, unknown>, message = "Refused") => ({
  token: "t",
  fetch: (async (input: RequestInfo | URL) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    const answer = answers[pathname] ?? 404;
    return typeof answer === "number" ? Response.json({ message }, { status: answer }) : Response.json(answer);
  }) as typeof fetch,
});

describe("fetchRuns", () => {
  it("also asks about runs under way that the lists don't have, and forgets deleted ones", async () => {
    const auth = github({
      "/repos/acme/api/actions/runs": { workflow_runs: [raw("acme/api", 1)] },
      "/repos/acme/web/actions/runs": { workflow_runs: [] },
      "/repos/acme/web/actions/runs/2": raw("acme/web", 2, "completed"),
    });
    const before = [known("acme/web", 2), known("acme/web", 3)];
    const read = await fetchRuns(auth, ["acme/api"], before);
    expect(read.unchecked).toEqual([]);
    expect(toReport(before, read, now).runs.map((r) => [r.id, r.state])).toEqual([
      [2, "passed"],
      [1, "running"],
    ]);
  });

  it("names the repos it couldn't check, and forgets their runs only if GitHub refused", async () => {
    const auth = github({ "/repos/acme/api/actions/runs": 403, "/repos/acme/web/actions/runs": 502 });
    const before = [known("acme/api", 1), known("acme/web", 2)];
    const report = toReport(before, await fetchRuns(auth, ["acme/web", "acme/api"], before), now);
    expect(report.unchecked).toEqual(["acme/api", "acme/web"]);
    expect(report.runs.map((r) => r.id)).toEqual([2]);
  });

  it("fails as a whole when the quota is spent, rather than say nothing is running", async () => {
    const auth = github({ "/repos/acme/api/actions/runs": 403 }, "API rate limit exceeded");
    await expect(fetchRuns(auth, ["acme/api"], [])).rejects.toMatchObject({ status: 403 });
  });
});

describe("fetchJobs", () => {
  const job = { id: 9, name: "test", status: "in_progress", conclusion: null, steps: [] };

  it("rereads what runs, but not what is over", async () => {
    const auth = github({ "/repos/acme/api/actions/runs/1/jobs": { jobs: [job] } });
    const failed: WorkflowRun = { ...known("acme/api", 2), state: "failed" };
    const before = [1, 2].map((id) => ({ id, key: jobsKey(id === 1 ? known("acme/api", 1) : failed), jobs: [] }));
    const read = await fetchJobs(auth, [known("acme/api", 1), failed], before);
    expect(read.map((r) => r.jobs.map((j) => j.name))).toEqual([["test"], []]);
  });

  it("does without a run it may not read, and keeps what it had when GitHub is down", async () => {
    const auth = github({ "/repos/acme/api/actions/runs/1/jobs": 403, "/repos/acme/api/actions/runs/2/jobs": 502 });
    const before = [{ id: 2, key: "old", jobs: [] }];
    const [one, two, three] = [1, 2, 3].map((id) => known("acme/api", id));
    expect(await fetchJobs(auth, [one, two], before)).toEqual([{ id: 1, key: jobsKey(one), jobs: [] }, before[0]]);
    await expect(fetchJobs(github({ "/repos/acme/api/actions/runs/3/jobs": 429 }), [three], [])).rejects.toMatchObject({ status: 429 });
  });
});
