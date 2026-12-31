import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { actionRequest, explainFailure } from "@/lib/actions";

import { performAction } from "./actions";
import { previewFiles, summarizeChecks } from "./detail";

const auth = { token: "t", api: "http://github.test" };
const SHA = "a".repeat(40);
let calls: { call: string; body: unknown }[] = [];
let answers: Record<string, unknown> = {};

beforeEach(() => {
  calls = [];
  answers = {};
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const call = `${init?.method ?? "GET"} ${url.replace(auth.api, "")}`;
    calls.push({ call, body: init?.body ? JSON.parse(init.body as string) : undefined });
    const key = Object.keys(answers).find((k) => call.startsWith(k));
    return key ? Response.json(answers[key]) : new Response(null, { status: 204 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const at = "2026-09-01T00:00:00Z";
const head = (date: string) => ({ commit: { sha: SHA, commit: { committer: { date } } } });

describe("performAction", () => {
  it("merges only the commit you saw", async () => {
    await performAction(auth, "me", { type: "merge", repo: "o/a", number: 1, sha: SHA, method: "squash" });
    expect(calls).toEqual([{ call: "PUT /repos/o/a/pulls/1/merge", body: { sha: SHA, merge_method: "squash" } }]);
  });

  it("deletes a branch only if nobody pushed to it since", async () => {
    answers = { "GET /repos/o/a/branches/": head(at) };
    const action = { type: "delete-branch", repo: "o/a", branch: "feat/x#1", committedAt: at } as const;
    await performAction(auth, "me", action);
    expect(calls.at(-1)?.call).toBe("DELETE /repos/o/a/git/refs/heads/feat/x%231");

    calls = [];
    answers = { "GET /repos/o/a/branches/": head("2026-09-02T00:00:00Z") };
    await expect(performAction(auth, "me", action)).rejects.toThrow("new commits");
    expect(calls.map((c) => c.call.split(" ")[0])).toEqual(["GET"]);
  });

  it("tags a branch before archiving deletes it", async () => {
    answers = { "GET /repos/o/a/branches/": head(at) };
    await performAction(auth, "me", { type: "archive-branch", repo: "o/a", branch: "spike", committedAt: at });
    expect(calls.slice(1)).toEqual([
      { call: "POST /repos/o/a/git/refs", body: { ref: "refs/tags/archive/spike", sha: SHA } },
      { call: "DELETE /repos/o/a/git/refs/heads/spike", body: undefined },
    ]);
  });

  it("says so when GitHub leaves out someone it can't assign", async () => {
    answers = { "POST /repos/o/a/issues/1/assignees": { assignees: [] } };
    await expect(performAction(auth, "me", { type: "assign", repo: "o/a", number: 1 })).rejects.toThrow("can't assign me");
  });

  it("reruns only the runs that failed", async () => {
    answers = {
      "GET /repos/o/a/pulls/1": { head: { sha: SHA } },
      "GET /repos/o/a/actions/runs": {
        workflow_runs: [
          { id: 1, status: "completed", conclusion: "success" },
          { id: 2, status: "completed", conclusion: "failure" },
          { id: 3, status: "in_progress", conclusion: null },
        ],
      },
    };
    await performAction(auth, "me", { type: "rerun", repo: "o/a", number: 1 });
    expect(calls.filter((c) => c.call.startsWith("POST")).map((c) => c.call)).toEqual(["POST /repos/o/a/actions/runs/2/rerun-failed-jobs"]);
  });
});

describe("actionRequest", () => {
  it.each([
    { type: "merge", repo: "o/a", number: 1, method: "squash" }, // no commit
    { type: "comment", repo: "o/a", number: 1, body: "  " },
    { type: "assign", repo: "../user", number: 1 },
    { type: "dismiss-alert", repo: "o/a", number: 1, url: "https://github.com/x", source: "dependabot", reason: "revoked" },
  ])("refuses %o", (bad) => expect(actionRequest.safeParse(bad).success).toBe(false));

  it("names the permission a refusal needs", () => {
    expect(explainFailure("merge", { message: "Forbidden", status: 403 })).toContain("Contents");
  });
});

describe("the inspector's detail", () => {
  const run = (name: string, status: string, conclusion: string | null) => ({
    __typename: "CheckRun" as const,
    name,
    status,
    conclusion,
    detailsUrl: null,
  });
  it("counts checks, and says when it didn't read them all", () => {
    const nodes = [
      run("a", "COMPLETED", "SUCCESS"),
      run("b", "COMPLETED", "SKIPPED"),
      run("c", "COMPLETED", "FAILURE"),
      run("d", "QUEUED", null),
    ];
    const all = summarizeChecks(nodes, 4);
    expect(all).toMatchObject({ total: 4, passed: 2, failed: 1, pending: 1, partial: false });
    expect(all.notable.map((c) => c.name)).toEqual(["c", "d"]);
    expect(summarizeChecks(nodes, 120).partial).toBe(true);
  });

  it("previews source before lockfiles and starts at the change", () => {
    const patch = "@@ -1,4 +1,4 @@\n one\n two\n-three\n+3\n";
    const f = (filename: string) => ({ filename, status: "modified", additions: 1, deletions: 1, patch });
    const files = previewFiles([f("pnpm-lock.yaml"), f("src/a.ts")]);
    expect(files.map((x) => x.path)).toEqual(["src/a.ts", "pnpm-lock.yaml"]);
    expect(files[0].lines.slice(0, 3)).toEqual([" two", "-three", "+3"]);
  });
});
