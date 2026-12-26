import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { GitHubError } from "./http";
import { fetchInbox, isFresh, lastGood, newest, type Inbox } from "./inbox";
import { MissingTokenError } from "./result";

const auth = { token: "t", api: "http://github.test" };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** Answers whichever list the query asks for, with nothing in it. */
const empty = (init?: RequestInit) => {
  const { query } = JSON.parse(init?.body as string) as { query: string };
  const section = query.match(/(\w+): search/)![1];
  return reply({ data: { viewer: { login: "me", avatarUrl: "a" }, [section]: { issueCount: 0, nodes: [] } } });
};

beforeEach(() => void vi.spyOn(console, "log").mockImplementation(() => {}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchInbox", () => {
  it("asks for each list on its own and puts them back together", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => empty(init));
    vi.stubGlobal("fetch", fetch);
    const inbox = await fetchInbox(auth, ["me"]);
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(inbox).toMatchObject({ viewer: { login: "me" }, review: { total: 0 }, untriaged: { total: 0, items: [] } });
  });

  it("asks for Dependabot's PRs apart from people's, and lists them together, newest first", async () => {
    const pr = (number: number, login: string, updatedAt: string) => ({
      __typename: "PullRequest",
      number,
      title: "t",
      url: `https://github.com/me/app/pull/${number}`,
      createdAt: updatedAt,
      updatedAt,
      state: "OPEN",
      author: { login },
      repository: { nameWithOwner: "me/app", isArchived: false },
      labels: { nodes: [] },
      comments: { totalCount: 0, nodes: [] },
      isDraft: false,
      reviewDecision: null,
      mergeable: "MERGEABLE",
      additions: 1,
      deletions: 1,
      commits: { nodes: [] },
      reviewRequests: { nodes: [] },
    });
    const searches: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const { query, variables } = JSON.parse(init?.body as string) as { query: string; variables: { q: string } };
      if (!query.includes("incoming: search")) return empty(init);
      searches.push(variables.q);
      const bot = !variables.q.includes("-author:app/dependabot");
      const incoming = bot
        ? { issueCount: 103, nodes: [pr(2, "dependabot", "2026-01-03T00:00:00Z"), pr(1, "dependabot", "2026-01-01T00:00:00Z")] }
        : { issueCount: 1, nodes: [pr(3, "ann", "2026-01-02T00:00:00Z")] };
      return reply({ data: { viewer: { login: "me", avatarUrl: "a" }, incoming } });
    });
    const { incoming, queries } = await fetchInbox(auth, ["me"]);
    expect(searches).toHaveLength(2);
    expect(incoming.total).toBe(104);
    expect(incoming.items.map((p) => p.number)).toEqual([2, 3, 1]);
    expect(queries.incoming).not.toContain("dependabot"); // the "See all on GitHub" link still covers both
  });

  it("retries a 502 once, and only the list that failed", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let failed = false;
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (failed || !(init!.body as string).includes("Inbox_mine")) return empty(init);
      failed = true;
      return reply({}, 502);
    });
    vi.stubGlobal("fetch", fetch);
    await expect(fetchInbox(auth, ["me"])).resolves.toMatchObject({ mine: { total: 0 } });
    expect(fetch).toHaveBeenCalledTimes(7);
  });

  it("gives up after the second 502, and never retries a refusal", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [status, calls] of [
      [502, 12],
      [403, 6],
    ]) {
      const fetch = vi.fn(async () => reply({ message: "no" }, status));
      vi.stubGlobal("fetch", fetch);
      await expect(fetchInbox(auth, ["me"])).rejects.toMatchObject({ status });
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(calls));
    }
    expect(logged.mock.calls.flat().join()).toMatch(/Inbox_mine failed \(403\) after \d+ms: no/);
  });
});

describe("stored inbox", () => {
  const inbox = { fetchedAt: "2026-01-01T00:00:00Z" } as Inbox;
  const at = Date.parse(inbox.fetchedAt);

  it("is current for a minute, or until GitHub reports a change", () => {
    expect(isFresh(inbox, 0, at + 59_000)).toBe(true);
    expect(isFresh(inbox, 0, at + 60_000)).toBe(false);
    expect(isFresh(inbox, at + 1, at + 2)).toBe(false);
  });

  it("never gives way to an older one", () => {
    const old = { ok: true as const, data: inbox };
    const fresh = { ok: true as const, data: { ...inbox, fetchedAt: "2026-01-01T00:05:00Z" } };
    expect(newest(fresh, old)).toBe(fresh);
    expect(newest(old, fresh)).toBe(fresh);
    expect(newest(undefined, old)).toBe(old);
  });

  it("stands in when GitHub fails, but not when you need to sign in", () => {
    expect(lastGood(inbox, new GitHubError("Bad gateway", 502))).toMatchObject({ fetchedAt: inbox.fetchedAt, stale: { status: 502 } });
    expect(() => lastGood(undefined, new GitHubError("Bad gateway", 502))).toThrow("Bad gateway");
    expect(() => lastGood(inbox, new GitHubError("Bad credentials", 401))).toThrow("Bad credentials");
    expect(() => lastGood(inbox, new MissingTokenError())).toThrow();
  });
});
