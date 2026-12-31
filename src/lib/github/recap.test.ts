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
});
