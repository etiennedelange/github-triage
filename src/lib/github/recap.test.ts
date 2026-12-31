import { describe, expect, it } from "vite-plus/test";

import { createMockGitHub } from "@/mock/github";

import { fetchRepoRecap } from "./recap";

const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000).toISOString().replace(/\.\d{3}Z$/, "Z");
const week = [iso(168), iso(0)] as const;

/** The fake GitHub, except for paths that `status` answers. */
const failing = (match: RegExp, status: number, message = "Not Found"): typeof fetch => {
  const mock = createMockGitHub();
  return async (input, init) => (match.test(new Request(input).url) ? Response.json({ message }, { status }) : mock(input, init));
};

describe("fetchRepoRecap", () => {
  it("reads commits, CI, alerts and the diff", async () => {
    const { recap } = await fetchRepoRecap({ token: "t", fetch: createMockGitHub() }, "acme/storefront", ...week);
    expect(recap.changes).toHaveLength(6);
    expect(recap.flags[0]).toMatchObject({ level: "danger", title: "Workflow runs with secrets for outside pull requests" });
    expect(recap.failures).toMatchObject([
      {
        workflow: "CI",
        times: 2,
        failed: ["end-to-end: Pay with a saved card"],
        fix: { how: "commit", title: "Fix flaky checkout test (#131)" },
      },
    ]);
    expect(recap.alerts.map((a) => a.what)).toEqual(["fixed", "opened"]);
    expect(recap.unread).toEqual([]);
  });

  it("says what it couldn't read, and keeps the rest", async () => {
    const auth = { token: "t", fetch: failing(/dependabot|compare/, 403) };
    const { recap } = await fetchRepoRecap(auth, "acme/storefront", ...week);
    expect(recap.changes).toHaveLength(6);
    expect(recap.unread).toEqual(
      expect.arrayContaining([expect.stringContaining("the diff"), expect.stringContaining("Dependabot alerts")]),
    );
  });

  it("stops when signed out or out of quota", async () => {
    const auth = { token: "t", fetch: failing(/actions\/runs/, 403, "API rate limit exceeded") };
    await expect(fetchRepoRecap(auth, "acme/storefront", ...week)).rejects.toThrow(/rate limit/);
  });

  /** The fake GitHub, with its answers to some paths changed. */
  const changed = (match: RegExp, change: (body: { files: object[]; workflow_runs: object[] }, url: string) => unknown): typeof fetch => {
    const mock = createMockGitHub();
    return async (input, init) => {
      const { url } = new Request(input);
      const res = await mock(input, init);
      return match.test(url) ? Response.json(change(res.ok ? await res.json() : { files: [], workflow_runs: [] }, url)) : res;
    };
  };

  it("says which files came without their lines, with or without Claude", async () => {
    const big = { filename: "src/big.ts", status: "added", additions: 9000, deletions: 0 };
    const auth = { token: "t", fetch: changed(/compare/, ({ files }) => ({ files: [...files, big] })) };
    const { recap } = await fetchRepoRecap(auth, "acme/storefront", ...week);
    expect(recap.unread).toEqual([expect.stringContaining("src/big.ts")]);
  });

  it.each([
    ["failure", 1, ["build: Compile"]],
    ["success", 0, undefined],
    ["cancelled", 0, undefined],
  ])("reads the attempt before a passed rerun: %s", async (conclusion, times, failed) => {
    let run: object | undefined;
    const auth = {
      token: "t",
      fetch: changed(/actions\/runs/, (body, url) => {
        if (url.includes("created=")) return { workflow_runs: [(run = { ...body.workflow_runs[0], run_attempt: 2 })] };
        const step = { name: "Compile", status: "completed", conclusion: "failure" };
        if (url.includes("/attempts/1/jobs")) return { jobs: [{ id: 1, ...step, name: "build", html_url: "/", steps: [step] }] };
        if (url.endsWith("/attempts/1")) return { ...run, run_attempt: 1, conclusion };
        throw new Error(`Not expected: ${url}`);
      }),
    };
    const { recap } = await fetchRepoRecap(auth, "acme/storefront", ...week);
    expect(recap.failures).toHaveLength(times);
    expect(recap.failures[0]?.failed).toEqual(failed);
  });
});
