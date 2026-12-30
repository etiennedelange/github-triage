import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { graphql, rest, write, type GitHubAuth } from "@/lib/github/http";
import { fetchInbox } from "@/lib/github/inbox";

import { OWNERS, VIEWER } from "./fixtures";
import { createMockGitHub, type MockWrite } from "./github";

const signIn = (): GitHubAuth => ({ token: "mock", fetch: createMockGitHub() });

describe("the fake GitHub", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("answers without touching the network", async () => {
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    const auth = signIn();
    expect(await graphql(auth, "query Viewer { viewer { login } }", {})).toEqual({ viewer: { login: VIEWER } });
    await rest(auth, "/rate_limit");
    expect(network).not.toHaveBeenCalled();
  });

  it("remembers a delete, but only in its own copy", async () => {
    const [one, two] = [signIn(), signIn()];
    const path = "/repos/acme/storefront/dependabot/alerts";
    const count = async (auth: GitHubAuth) => (await rest<unknown[]>(auth, path)).length;
    const before = await count(one);
    await write(one, "PATCH", `${path}/14`, { state: "dismissed" });
    expect(await count(one)).toBe(before - 1);
    expect(await count(two)).toBe(before);
  });

  it("replays earlier writes, but not refused ones", async () => {
    const writes: MockWrite[] = [];
    const first: GitHubAuth = { token: "mock", fetch: createMockGitHub([], (w) => writes.push(w)) };
    const path = "/repos/acme/storefront/dependabot/alerts";
    await write(first, "PATCH", `${path}/14`, { state: "dismissed" });
    await expect(write(first, "PATCH", "/repos/acme/storefront/code-scanning/alerts/7", {})).rejects.toMatchObject({ status: 403 });
    expect(writes).toHaveLength(1);
    const again: GitHubAuth = { token: "mock", fetch: createMockGitHub(writes) };
    const numbers = async (auth: GitHubAuth) => (await rest<{ number: number }[]>(auth, path)).map((a) => a.number);
    expect(await numbers(again)).toEqual([13]);
    expect(await numbers(first)).toEqual([13]);
  });

  it("has other people do things too, and take them back a round later", async () => {
    const auth = signIn();
    const next = () => write<{ key: string; last: boolean }>(auth, "POST", "/mock/next", {});
    const now = async () => {
      const { review, untriaged, incoming } = await fetchInbox(auth, OWNERS);
      return {
        checks:
          review.items.find((i) => i.number === 233)?.kind === "pr" && review.items.flatMap((i) => (i.number === 233 ? [i.checks] : [])),
        opened: untriaged.items.some((i) => i.number === 237),
        merged: !incoming.items.some((i) => i.number === 235),
      };
    };
    expect(await now()).toEqual({ checks: ["pending"], opened: false, merged: false });
    expect((await Promise.all([next(), next(), next()])).map((e) => e?.last)).toEqual([false, false, true]);
    expect(await now()).toEqual({ checks: ["failing"], opened: true, merged: true });
    await Promise.all([next(), next(), next()]);
    expect(await now()).toEqual({ checks: ["passing"], opened: false, merged: false });
  });

  it("finishes a workflow run while you watch", async () => {
    const auth = signIn();
    const state = async () => (await rest<{ status: string; conclusion: string }>(auth, "/repos/acme/api/actions/runs/902")).conclusion;
    expect(await state()).toBeNull();
    await write(auth, "POST", "/mock/next", {});
    expect(await state()).toBe("failure");
    const { jobs } = await rest<{ jobs: { conclusion: string; steps: { name: string; conclusion: string }[] }[] }>(
      auth,
      "/repos/acme/api/actions/runs/902/jobs",
    );
    expect(jobs.map((j) => j.conclusion)).toEqual(["success", "failure", "success"]);
    expect(jobs[1].steps.find((s) => s.conclusion === "failure")?.name).toBe("Integration tests");
  });

  it("refuses what it doesn't know", async () => {
    await expect(rest(signIn(), "/nope")).rejects.toMatchObject({ status: 404 });
  });

  it("fills the inbox", async () => {
    const inbox = await fetchInbox(signIn(), OWNERS);
    expect(inbox.viewer.login).toBe(VIEWER);
    expect(JSON.stringify(inbox)).not.toContain("127.0.0.1");
  });
});
