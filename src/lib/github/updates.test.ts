import { expect, it } from "vite-plus/test";

import { createMockGitHub, type MockWrite } from "@/mock/github";

import { performAction } from "./actions";
import type { GitHubAuth } from "./http";
import { fetchUpdate } from "./updates";

const demo = () => {
  const writes: MockWrite[] = [];
  const auth: GitHubAuth = { token: "mock", fetch: createMockGitHub([], (w) => writes.push(w)) };
  const look = (repo: string, number: number) => fetchUpdate(auth, "me", repo, number);
  const act = async (type: "merge-update" | "refresh-update", repo: string, number: number, sha?: string) =>
    performAction(auth, "me", { type, repo, number, sha: sha ?? (await look(repo, number)).sha });
  return { writes, look, act };
};

it("merges a safe update by squashing the commit it judged", async () => {
  const { writes, look, act } = demo();
  const { sha } = await look("acme/storefront", 96);
  await act("merge-update", "acme/storefront", 96);
  expect(writes).toEqual([{ method: "PUT", path: "/repos/acme/storefront/pulls/96/merge", body: { sha, merge_method: "squash" } }]);
});

it("won't merge a second one until its checks ran on top of the first", async () => {
  const { writes, look, act } = demo();
  await act("merge-update", "acme/storefront", 96);
  expect((await look("acme/storefront", 94)).state).toBe("refresh");
  await expect(act("merge-update", "acme/storefront", 94)).rejects.toThrow("Another update was merged");
  await act("refresh-update", "acme/storefront", 94);
  expect(writes.at(-1)).toMatchObject({ path: "/repos/acme/storefront/issues/94/comments", body: { body: "@dependabot rebase" } });
  expect((await look("acme/storefront", 94)).state).toBe("safe");
});

it("refuses a major version, someone's own pull request and a commit you didn't see", async () => {
  const { writes, act } = demo();
  await expect(act("merge-update", "demo-maintainer-account/dotfiles", 14)).rejects.toThrow("Major version");
  await expect(act("merge-update", "acme/api", 235)).rejects.toThrow("isn't Dependabot's");
  await expect(act("merge-update", "acme/storefront", 96, "b".repeat(40))).rejects.toThrow("changed since you looked");
  expect(writes).toEqual([]);
});

it("doesn't take settings GitHub leaves out for a repo you can't merge in", async () => {
  const fake = createMockGitHub();
  // What an app without write access to Contents gets.
  const fetch: typeof globalThis.fetch = async (input, init) =>
    new URL(input as string).pathname === "/repos/acme/storefront" ? Response.json({}) : fake(input, init);
  expect(await fetchUpdate({ token: "mock", fetch }, "me", "acme/storefront", 96)).toMatchObject({ state: "safe", mayRefuse: true });
});
