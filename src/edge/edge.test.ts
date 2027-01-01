import { describe, expect, it, vi } from "vite-plus/test";

import { handleAuth, sessionUser, unauthenticated } from "./auth";
import { hmacHex, signSession, verifySession, verifyWebhook } from "./crypto";
import { changesFor } from "./events";
import { subjectUrls } from "./refetch";
import { TokenKeeper, type StoredTokens } from "./tokens";

describe("webhook signatures", () => {
  it("accepts GitHub's sha256 HMAC over the raw body and nothing else", async () => {
    const body = '{"zen":"Keep it logically awesome."}';
    const good = `sha256=${await hmacHex("s3cret", body)}`;
    expect(await verifyWebhook("s3cret", body, good)).toBe(true);
    expect(await verifyWebhook("s3cret", body + " ", good)).toBe(false);
    expect(await verifyWebhook("other", body, good)).toBe(false);
    expect(await verifyWebhook("s3cret", body, null)).toBe(false);
    expect(await verifyWebhook("s3cret", body, "sha256=zz")).toBe(false);
    expect(await verifyWebhook("", body, good)).toBe(false);
  });
});

describe("session cookie", () => {
  it("round-trips and rejects tampering and expiry", async () => {
    const v = await signSession("k", "octocat", 2_000);
    expect(await verifySession("k", v, 1_000)).toBe("octocat");
    expect(await verifySession("k", v, 2_000)).toBeNull();
    expect(await verifySession("k", v.replace("octocat", "hubot"), 1_000)).toBeNull();
    expect(await verifySession("k", v.replace(".2000.", ".9999."), 1_000)).toBeNull();
    expect(await verifySession("other", v, 1_000)).toBeNull();
    expect(await verifySession("k", undefined, 1_000)).toBeNull();
  });

  it("drops sessions for users removed from the allowlist", async () => {
    const v = await signSession("k", "583231", Date.now() + 60_000);
    const req = new Request("https://t.dev/", { headers: { Cookie: `x=1; __Host-session=${v}` } });
    expect(await sessionUser(req, { SESSION_SECRET: "k", ALLOWED_USER_IDS: "583231, 42" })).toBe("583231");
    expect(await sessionUser(req, { SESSION_SECRET: "k", ALLOWED_USER_IDS: "42" })).toBeNull();
    expect(await sessionUser(req, { SESSION_SECRET: "k", ALLOWED_USER_IDS: "" })).toBeNull();
  });

  it("refuses a session from before, when they went by login, even if that login is still listed", async () => {
    const v = await signSession("k", "octocat", Date.now() + 60_000);
    const req = new Request("https://t.dev/", { headers: { Cookie: `__Host-session=${v}` } });
    expect(await sessionUser(req, { SESSION_SECRET: "k", ALLOWED_USER_IDS: "octocat" })).toBeNull();
  });

  it("redirects page loads to sign-in and 401s everything else", () => {
    const page = unauthenticated(new Request("https://t.dev/?repo=a/b", { headers: { Accept: "text/html" } }));
    expect(page.status).toBe(302);
    expect(page.headers.get("Location")).toBe("https://t.dev/signin");
    expect(unauthenticated(new Request("https://t.dev/api/live")).status).toBe(401);
    expect(unauthenticated(new Request("https://t.dev/", { method: "POST", headers: { Accept: "text/html" } })).status).toBe(401);
  });
});

describe("OAuth callback", () => {
  const env = { GITHUB_CLIENT_ID: "cid", GITHUB_CLIENT_SECRET: "csec", SESSION_SECRET: "k", ALLOWED_USER_IDS: "583231" };
  const callback = (state = "abc", cookieState = "abc") =>
    new Request(`https://t.dev/auth/callback?code=c0de&state=${state}`, { headers: { Cookie: `__Host-oauth-state=${cookieState}` } });

  function github(login: string, id = 583231) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith("/login/oauth/access_token")) {
        return Response.json({ access_token: "ghu_x", expires_in: 28800, refresh_token: "ghr_y", refresh_token_expires_in: 15811200 });
      }
      if (url.endsWith("/user")) return Response.json({ id, login });
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;
  }

  it("starts at GitHub with a state cookie", async () => {
    const res = (await handleAuth(new Request("https://t.dev/auth/login"), env, { saveTokens: vi.fn(), signOut: vi.fn() }))!;
    const location = new URL(res.headers.get("Location")!);
    expect(location.origin + location.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(location.searchParams.get("redirect_uri")).toBe("https://t.dev/auth/callback");
    expect(res.headers.get("Set-Cookie")).toContain(`__Host-oauth-state=${location.searchParams.get("state")};`);
  });

  it("rejects a state mismatch without talking to GitHub", async () => {
    const fetch = github("octocat");
    const res = (await handleAuth(callback("abc", "evil"), env, { saveTokens: vi.fn(), signOut: vi.fn(), fetch }))!;
    expect(res.headers.get("Location")).toBe("/signin?reason=expired");
    expect(res.headers.get("Set-Cookie")).not.toContain("__Host-session");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("goes back to the sign-in screen if you cancel on GitHub", async () => {
    const fetch = github("octocat");
    const req = new Request("https://t.dev/auth/callback?error=access_denied&state=abc");
    const res = (await handleAuth(req, env, { saveTokens: vi.fn(), signOut: vi.fn(), fetch }))!;
    expect(res.headers.get("Location")).toBe("/signin?reason=cancelled");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses users not on the allowlist and stores nothing, whatever their login", async () => {
    const saveTokens = vi.fn();
    const res = (await handleAuth(callback(), env, { saveTokens, signOut: vi.fn(), fetch: github("octocat", 666) }))!;
    expect(res.headers.get("Location")).toBe("/signin?reason=denied");
    expect(res.headers.get("Set-Cookie")).not.toContain("__Host-session");
    expect(saveTokens).not.toHaveBeenCalled();
  });

  it("stores tokens in the Hub and sets a session for allowed users", async () => {
    const saveTokens = vi.fn();
    const res = (await handleAuth(callback(), env, { saveTokens, signOut: vi.fn(), fetch: github("octocat"), now: () => 1_000 }))!;
    expect(res.status).toBe(302);
    expect(saveTokens).toHaveBeenCalledWith({
      id: 583231,
      login: "octocat",
      access: "ghu_x",
      accessExpiresAt: 1_000 + 28_800_000,
      refresh: "ghr_y",
      refreshExpiresAt: 1_000 + 15_811_200_000,
    });
    const session = res.headers.getSetCookie().find((c) => c.startsWith("__Host-session="))!;
    expect(session).toMatch(/HttpOnly; Secure; SameSite=Lax/);
  });

  it("only signs out on POST", async () => {
    const signOut = vi.fn();
    expect((await handleAuth(new Request("https://t.dev/auth/logout"), env, { saveTokens: vi.fn(), signOut }))!.status).toBe(405);
    expect(signOut).not.toHaveBeenCalled();
    const res = (await handleAuth(new Request("https://t.dev/auth/logout", { method: "POST" }), env, { saveTokens: vi.fn(), signOut }))!;
    expect(signOut).toHaveBeenCalledOnce();
    expect(res.headers.get("Set-Cookie")).toContain("__Host-session=; ");
  });
});

describe("token refresh", () => {
  function setup(tokens: StoredTokens | undefined, respond: () => Promise<Response>) {
    let stored = tokens;
    const store = {
      get: async () => stored,
      put: async (t: StoredTokens) => void (stored = t),
      delete: async () => void (stored = undefined),
    };
    const fetch = vi.fn(respond) as unknown as typeof globalThis.fetch;
    const keeper = new TokenKeeper(store, { clientId: "cid", clientSecret: "csec" }, fetch, () => 1_000_000);
    return { keeper, fetch, stored: () => stored };
  }
  const expiring: StoredTokens = {
    id: 583231,
    login: "octocat",
    access: "old",
    accessExpiresAt: 1_000_000 + 60_000,
    refresh: "r1",
    refreshExpiresAt: 9e12,
  };

  it("serves a fresh token without refreshing", async () => {
    const { keeper, fetch } = setup({ ...expiring, accessExpiresAt: 9e12 }, async () => Response.json({}));
    expect(await keeper.get()).toBe("old");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refreshes once for concurrent callers (refresh tokens are single-use)", async () => {
    const { keeper, fetch, stored } = setup(expiring, async () => {
      await new Promise((r) => setTimeout(r, 5));
      return Response.json({ access_token: "new", expires_in: 28800, refresh_token: "r2", refresh_token_expires_in: 100 });
    });
    const tokens = await Promise.all([keeper.get(), keeper.get(), keeper.get(true)]);
    expect(tokens).toEqual(["new", "new", "new"]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(stored()?.refresh).toBe("r2");
  });

  it("signs out when GitHub rejects the refresh token, but not on network errors", async () => {
    const rejected = setup(expiring, async () => Response.json({ error: "bad_refresh_token" }));
    expect(await rejected.keeper.get()).toBeNull();
    expect(rejected.stored()).toBeUndefined();

    const offline = setup(expiring, async () => {
      throw new TypeError("network");
    });
    expect(await offline.keeper.get()).toBe("old"); // still valid for another minute
    expect(offline.stored()?.refresh).toBe("r1");
  });
});

describe("webhook → changes", () => {
  const repository = { full_name: "acme/api", default_branch: "main" };

  it("reduces PR and issue activity to one subject", () => {
    expect(changesFor("pull_request", { action: "opened", repository, pull_request: { number: 7 } })).toEqual([
      { kind: "subject", key: "acme/api#7" },
    ]);
    expect(changesFor("pull_request_review", { action: "submitted", repository, pull_request: { number: 7 } })).toEqual([
      { kind: "subject", key: "acme/api#7" },
    ]);
    expect(changesFor("issue_comment", { action: "created", repository, issue: { number: 3 } })).toEqual([
      { kind: "subject", key: "acme/api#3" },
    ]);
  });

  it("maps finished check suites to their PRs and ignores the rest", () => {
    const check_suite = { pull_requests: [{ number: 1 }, { number: 2 }] };
    expect(changesFor("check_suite", { action: "completed", repository, check_suite })).toEqual([
      { kind: "subject", key: "acme/api#1" },
      { kind: "subject", key: "acme/api#2" },
    ]);
    expect(changesFor("check_suite", { action: "requested", repository, check_suite })).toEqual([]);
  });

  it("rechecks the default branch when its checks finish, and a repo's PRs when GitHub doesn't say which one", () => {
    const suite = (head_branch: string | null) => ({ action: "completed", repository, check_suite: { head_branch, pull_requests: [] } });
    expect(changesFor("check_suite", suite("main"))).toEqual([{ kind: "default-branch", repo: "acme/api" }]);
    expect(changesFor("check_suite", suite("feature"))).toEqual([]);
    expect(changesFor("check_suite", suite(null))).toEqual([{ kind: "repo-checks", repo: "acme/api" }]);
    const status = (state: string, name: string) => ({ state, repository, branches: [{ name }] });
    expect(changesFor("status", status("failure", "main"))).toEqual([{ kind: "default-branch", repo: "acme/api" }]);
    expect(changesFor("status", status("success", "feature"))).toEqual([{ kind: "repo-checks", repo: "acme/api" }]);
    expect(changesFor("status", status("pending", "main"))).toEqual([]);
  });

  it("takes a workflow run from its own event, and nothing from one it can't read", () => {
    const workflow_run = {
      id: 5,
      name: "Deploy",
      event: "push",
      head_branch: "main",
      status: "in_progress",
      conclusion: null,
      html_url: "https://github.com/acme/api/actions/runs/5",
      created_at: "2026-12-30T10:00:00Z",
      updated_at: "2026-12-30T10:00:05Z",
      repository,
    };
    expect(changesFor("workflow_run", { action: "in_progress", repository, workflow_run })).toMatchObject([
      { kind: "workflow", run: { id: 5, repo: "acme/api", name: "Deploy", state: "running" } },
    ]);
    expect(changesFor("workflow_run", { action: "in_progress", repository, workflow_run: { id: "x" } })).toEqual([]);
  });

  it("rechecks open PRs only when the default branch moves, and stale branches on any other push", () => {
    expect(changesFor("push", { ref: "refs/heads/main", repository })).toEqual([
      { kind: "repo-prs", repo: "acme/api" },
      { kind: "default-branch", repo: "acme/api" },
    ]);
    expect(changesFor("push", { ref: "refs/heads/feature", repository })).toEqual([{ kind: "branches", repo: "acme/api" }]);
  });

  it("turns the Claude Action's comment, branch and PR into run progress", () => {
    const bot = { login: "claude[bot]", avatar_url: "a", html_url: "h" };
    expect(changesFor("issue_comment", { action: "created", repository, issue: { number: 3 }, sender: bot })).toEqual([
      { kind: "subject", key: "acme/api#3" },
      { kind: "claude", signal: { kind: "working", repo: "acme/api", number: 3 } },
    ]);
    expect(
      changesFor("issue_comment", { action: "created", repository, issue: { number: 3 }, sender: { ...bot, login: "octocat" } }),
    ).toEqual([{ kind: "subject", key: "acme/api#3" }]);
    const ref = "refs/heads/claude/issue-3-20260928-1200";
    expect(changesFor("push", { ref, repository })).toEqual([
      { kind: "branches", repo: "acme/api" },
      { kind: "claude", signal: { kind: "branch", repo: "acme/api", number: 3, branch: "claude/issue-3-20260928-1200" } },
    ]);
    expect(changesFor("push", { ref, deleted: true, repository })).toEqual([{ kind: "branches", repo: "acme/api" }]);
    const pull_request = { number: 8, html_url: "https://github.com/acme/api/pull/8", head: { ref: "claude/issue-3-20260928-1200" } };
    expect(changesFor("pull_request", { action: "opened", repository, pull_request })).toEqual([
      { kind: "subject", key: "acme/api#8" },
      { kind: "claude", signal: { kind: "pr", repo: "acme/api", number: 3, url: pull_request.html_url } },
    ]);
    expect(changesFor("pull_request", { action: "synchronize", repository, pull_request })).toEqual([
      { kind: "subject", key: "acme/api#8" },
    ]);
  });

  it("names the alert a payload is about", () => {
    const alert = {
      number: 4,
      html_url: "https://github.com/acme/api/security/dependabot/4",
      created_at: "2026-09-01T00:00:00Z",
      security_advisory: { summary: "RCE", severity: "critical" },
      dependency: { package: { name: "x", ecosystem: "npm" } },
    };
    expect(changesFor("dependabot_alert", { action: "created", repository, alert })).toEqual([
      {
        kind: "alert",
        alert: expect.objectContaining({ source: "dependabot", severity: "critical", repo: "acme/api", url: alert.html_url }),
      },
    ]);
    expect(changesFor("dependabot_alert", { action: "fixed", repository, alert })).toEqual([{ kind: "alert-gone", url: alert.html_url }]);
    expect(changesFor("secret_scanning_alert", { action: "created", repository, alert: { number: 9, html_url: "u" } })).toEqual([
      { kind: "alert-refetch", repo: "acme/api", source: "secret-scanning", number: 9 },
    ]);
  });

  it("drops a deleted, archived or uninstalled repo's alerts", () => {
    expect(changesFor("repository", { action: "deleted", repository })).toEqual([
      { kind: "repo-gone", repo: "acme/api" },
      { kind: "repos" },
    ]);
    expect(changesFor("repository", { action: "archived", repository })).toEqual([
      { kind: "repo-gone", repo: "acme/api" },
      { kind: "repos" },
    ]);
    expect(changesFor("repository", { action: "renamed", repository })).toEqual([{ kind: "repos" }]);
    expect(changesFor("installation_repositories", { action: "removed", repositories_removed: [{ full_name: "acme/web" }] })).toEqual([
      { kind: "repo-gone", repo: "acme/web" },
      { kind: "resync" },
    ]);
    expect(changesFor("installation_repositories", { action: "added", repositories_added: [] })).toEqual([{ kind: "resync" }]);
  });

  it("carries who starred, where and when", () => {
    const sender = { login: "fan", avatar_url: "a", html_url: "https://github.com/fan" };
    const star = {
      kind: "star",
      at: "2026-09-28T10:00:00Z",
      user: { login: "fan", avatarUrl: "a", url: "https://github.com/fan" },
      repo: "acme/api",
    };
    expect(changesFor("star", { action: "created", repository, sender, starred_at: star.at })).toEqual([
      { kind: "star", starred: true, star },
    ]);
    expect(changesFor("star", { action: "deleted", repository, sender, starred_at: null })).toMatchObject([
      { kind: "star", starred: false },
    ]);
    expect(changesFor("star", { action: "created", repository })).toEqual([]);
  });

  it("ignores unknown events and malformed payloads", () => {
    expect(changesFor("fork", { action: "created", repository })).toEqual([]);
    expect(changesFor("pull_request", "nope")).toEqual([]);
  });

  it("knows both URLs a missing subject could have been shown under", () => {
    expect(subjectUrls("acme/api#7")).toEqual(["https://github.com/acme/api/pull/7", "https://github.com/acme/api/issues/7"]);
  });
});
