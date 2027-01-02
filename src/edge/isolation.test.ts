// Two people on one deployment, with the real Worker and Hubs on a stand-in for Cloudflare and GitHub. Nothing of one
// may ever reach the other: not in an answer, on a socket, in a notification or in what their Hub stores.

import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
vi.stubGlobal("__BUILD_ID__", "test");

const { default: app, Hub } = await import("@/worker");
const { hmacHex, signSession } = await import("./crypto");

const ALICE = { id: 1, login: "alice" };
const BOB = { id: 2, login: "bob" };
type Person = typeof ALICE;

/** Alice's own, one she shares with Bob who can only read it, and Bob's own. The App is installed on all three. */
const PRIVATE = { id: 10, full_name: "alice/secret-plans", installation: 100 };
const SHARED = { id: 30, full_name: "team/shared", installation: 300 };
const BOBS = { id: 20, full_name: "bob/diary", installation: 200 };
type Repo = typeof PRIVATE;

let readable: Map<number, Repo[]>;
let alertsFor: Map<number, string[]>;
let githubDown: boolean;
/** Who a code or a token belongs to. */
let accounts: Map<string, Person>;
const pushes: string[] = [];

const ALERT = {
  number: 7,
  state: "open",
  html_url: "https://github.com/team/shared/security/secret-scanning/7",
  created_at: "2027-01-01T00:00:00Z",
  secret_type: "stripe_api_key",
  secret_type_display_name: "Stripe key",
};

async function github(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const { hostname, pathname } = new URL(req.url);
  if (hostname === "push.example") {
    pushes.push(req.url);
    return new Response(null, { status: 201 });
  }
  if (pathname === "/login/oauth/access_token") {
    const { code } = (await req.json()) as { code: string };
    return Response.json({ access_token: `token-${code}` });
  }
  const who = accounts.get(req.headers.get("Authorization")?.replace("Bearer ", "") ?? "");
  if (!who) return Response.json({ message: "Bad credentials" }, { status: 401 });
  if (pathname === "/user") return Response.json(who);
  if (githubDown) return Response.json({ message: "Server error" }, { status: 500 });
  const repos = readable.get(who.id) ?? [];
  if (pathname === "/user/installations") {
    const ids = [...new Set(repos.map((r) => r.installation))];
    return Response.json({ installations: ids.map((id) => ({ id })) });
  }
  const installation = pathname.match(/^\/user\/installations\/(\d+)\/repositories$/)?.[1];
  if (installation) return Response.json({ repositories: repos.filter((r) => r.installation === Number(installation)) });
  const alert = pathname.match(/^\/repos\/(.+?)\/secret-scanning\/alerts\/7$/)?.[1];
  if (alert && alertsFor.get(who.id)?.includes(alert)) return Response.json(ALERT);
  return Response.json({ message: "Not Found" }, { status: 404 });
}

class Storage {
  readonly data = new Map<string, unknown>();
  get(key: string | string[]) {
    return Promise.resolve(
      typeof key === "string"
        ? structuredClone(this.data.get(key))
        : new Map(key.filter((k) => this.data.has(k)).map((k) => [k, structuredClone(this.data.get(k))])),
    );
  }
  async put(key: string | Record<string, unknown>, value?: unknown) {
    for (const [k, v] of typeof key === "string" ? [[key, value] as const] : Object.entries(key)) this.data.set(k, structuredClone(v));
  }
  async delete(key: string | string[]) {
    for (const k of [key].flat()) this.data.delete(k);
  }
  list({ prefix }: { prefix: string }) {
    return Promise.resolve(new Map([...this.data].filter(([k]) => k.startsWith(prefix))));
  }
  async deleteAll() {
    this.data.clear();
  }
  async setAlarm() {}
  async deleteAlarm() {}
}

/** One deployment: Hubs made on first use by name, each with storage and an open tab of its own. */
function deploy() {
  const hubs = new Map<string, { hub: InstanceType<typeof Hub>; storage: Storage; sent: string[] }>();
  const at = (name: string) => {
    let found = hubs.get(name);
    if (!found) {
      const storage = new Storage();
      const sent: string[] = [];
      const ctx = {
        id: { name },
        storage,
        blockConcurrencyWhile: (fn: () => Promise<void>) => fn(),
        getWebSockets: () => [{ send: (m: string) => sent.push(m), close: () => {} }],
      };
      found = { hub: new Hub(ctx as never, env as never), storage, sent };
      hubs.set(name, found);
    }
    return found;
  };
  const env = {
    GITHUB_CLIENT_ID: "cid",
    GITHUB_CLIENT_SECRET: "csec",
    GITHUB_WEBHOOK_SECRET: "hook",
    SESSION_SECRET: "session",
    ALLOWED_USER_IDS: "1,2",
    ASSETS: { fetch: async () => new Response("page", { headers: { "Content-Type": "text/html" } }) },
    HUB: { idFromName: (name: string) => name, get: (name: string) => at(name).hub },
  };

  const waiting: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => waiting.push(p), passThroughOnException() {} };
  const request = (path: string, init?: RequestInit) => app.fetch(new Request(`https://t.dev${path}`, init), env, ctx as never);

  return {
    env,
    request,
    at,
    /** Everything a person's Hub has stored or sent, as text. */
    everythingOf: (who: Person) => {
      const { storage, sent } = at(`user:${who.id}`);
      return JSON.stringify([[...storage.data], sent]);
    },
    async signIn(who: Person): Promise<string> {
      accounts.set(`token-${who.login}`, who);
      const res = await request(`/auth/callback?code=${who.login}&state=s`, { headers: { Cookie: "__Host-oauth-state=s" } });
      return res.headers
        .getSetCookie()
        .find((c) => c.startsWith("__Host-session=") && !c.startsWith("__Host-session=;"))!
        .split(";")[0];
    },
    async webhook(event: string, payload: object) {
      const body = JSON.stringify(payload);
      const res = await request("/api/github/webhook", {
        method: "POST",
        body,
        headers: {
          "X-Hub-Signature-256": `sha256=${await hmacHex("hook", body)}`,
          "X-GitHub-Event": event,
          "X-GitHub-Delivery": crypto.randomUUID(),
        },
      });
      expect(res.status).toBe(202);
      await Promise.all(waiting.splice(0));
    },
  };
}

const sender = { login: "carol", avatar_url: "https://a.dev/c", html_url: "https://github.com/carol" };
const from = ({ installation, ...repository }: Repo) => ({ repository, installation: { id: installation }, sender });
const star = (repo: Repo) => ({ action: "created", starred_at: "2027-01-01T00:00:00Z", ...from(repo) });
const issue = (repo: Repo) => ({
  action: "assigned",
  assignee: { login: "bob" },
  issue: { number: 1, title: "Launch code is 0000", html_url: `https://github.com/${repo.full_name}/issues/1`, user: { login: "carol" } },
  ...from(repo),
});

let app1: ReturnType<typeof deploy>;
beforeEach(() => {
  vi.useRealTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", github);
  githubDown = false;
  pushes.length = 0;
  accounts = new Map();
  readable = new Map([
    [1, [PRIVATE, SHARED]],
    [2, [SHARED, BOBS]],
  ]);
  alertsFor = new Map([[1, [SHARED.full_name, PRIVATE.full_name]]]);
  app1 = deploy();
});

describe("webhooks", () => {
  it("reach only the people who can read the repo", async () => {
    await app1.signIn(ALICE);
    await app1.signIn(BOB);
    await app1.webhook("star", star(PRIVATE));
    expect(app1.everythingOf(ALICE)).toContain("alice/secret-plans");
    expect(app1.everythingOf(BOB)).not.toContain("secret-plans");
    expect(app1.at("user:2").sent).toEqual([]);

    await app1.webhook("star", star(SHARED));
    expect(app1.everythingOf(ALICE)).toContain("team/shared");
    expect(app1.everythingOf(BOB)).toContain("team/shared");
  });

  it("send no notification about a repo you can't read, even one that names you", async () => {
    await app1.signIn(ALICE);
    await app1.signIn(BOB);
    const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const base64 = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) => Buffer.from(b as ArrayBuffer).toString("base64url");
    const keys = { p256dh: base64(await crypto.subtle.exportKey("raw", pair.publicKey)), auth: base64(new Uint8Array(16)) };
    await app1.at("user:2").hub.subscribePush({ endpoint: "https://push.example/bob", keys }, "https://t.dev", false);

    await app1.webhook("issues", issue(PRIVATE));
    expect(pushes).toEqual([]);
    // The same one about his own repo does arrive, so the silence above means something.
    await app1.webhook("issues", issue(BOBS));
    expect(pushes).toEqual(["https://push.example/bob"]);
  });

  it("give away no alert to someone who can read the repo but not its alerts", async () => {
    await app1.signIn(ALICE);
    await app1.signIn(BOB);
    await app1.webhook("secret_scanning_alert", { action: "created", alert: ALERT, ...from(SHARED) });
    expect(app1.at("user:1").sent.join()).toContain("secret-scanning/7");
    expect(app1.everythingOf(BOB)).not.toContain("secret-scanning/7");
    // Nor that there was one.
    await app1.webhook("secret_scanning_alert", { action: "resolved", alert: ALERT, ...from(SHARED) });
    expect(app1.everythingOf(BOB)).not.toContain("secret-scanning/7");
  });

  it("stop within a minute of losing access", async () => {
    await app1.signIn(BOB);
    await app1.webhook("star", star(BOBS));
    readable.set(2, [BOBS]);
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    await app1.webhook("star", star(SHARED));
    expect(app1.everythingOf(BOB)).not.toContain("team/shared");
  });

  it("are dropped while GitHub can't say who may read the repo, and the lists are reread", async () => {
    await app1.signIn(ALICE);
    githubDown = true;
    await app1.webhook("star", star(PRIVATE));
    expect(app1.everythingOf(ALICE)).not.toContain("secret-plans");
    expect(app1.at("user:1").storage.data.get("inboxChangedAt")).toBeGreaterThan(0);
  });

  it("aren't judged on an old answer while GitHub is down", async () => {
    await app1.signIn(BOB);
    await app1.webhook("star", star(BOBS));
    githubDown = true;
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    await app1.webhook("star", star(SHARED));
    expect(app1.everythingOf(BOB)).not.toContain("team/shared");
  });

  it("aren't kept for someone who is signed out", async () => {
    await app1.webhook("star", star(PRIVATE));
    expect(app1.everythingOf(ALICE)).not.toContain("secret-plans");
  });

  it("about an installation reach only who can see it, also as it goes", async () => {
    await app1.signIn(ALICE);
    await app1.signIn(BOB);
    await app1.webhook("star", star(SHARED));
    app1.at("user:2").sent.length = 0;
    readable.set(1, [SHARED]);
    const removed = { action: "removed", repositories_removed: [{ full_name: PRIVATE.full_name }], installation: { id: 100 } };
    await app1.webhook("installation_repositories", removed);
    expect(app1.at("user:1").sent.join()).toContain("resync");
    expect(app1.at("user:2").sent).toEqual([]);
  });
});

describe("the API", () => {
  it("answers from your own Hub, whoever you ask as", async () => {
    const [alice, bob] = [await app1.signIn(ALICE), await app1.signIn(BOB)];
    await app1.at("user:1").storage.put("scores", [{ at: 1, value: 42 }]);
    const ask = (Cookie: string, path = "/api/score") => app1.request(path, { headers: { Cookie, "X-User": "1" } });
    expect(await (await ask(alice)).text()).toContain("42");
    const his = await ask(bob, "/api/score?user=1&login=alice");
    expect(await his.text()).not.toContain("42");
    expect(his.headers.get("X-User")).toBe("2");
    expect(his.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("refuses anyone without a session, with a forged one, or no longer on the list", async () => {
    const alice = await app1.signIn(ALICE);
    const status = async (Cookie: string) => (await app1.request("/api/score", { headers: { Cookie } })).status;
    expect(await status("")).toBe(401);
    expect(await status(`__Host-session=${await signSession("guess", "1", Date.now() + 1e6)}`)).toBe(401);
    expect(await status(alice.replace("=1.", "=2."))).toBe(401);
    expect(await status(alice)).toBe(200);
    app1.env.ALLOWED_USER_IDS = "2";
    expect(await status(alice)).toBe(401);
  });

  it("opens the live connection only for its own pages", async () => {
    const Cookie = await app1.signIn(ALICE);
    const open = async (Origin?: string) =>
      (await app1.request("/api/live", { headers: { Cookie, Upgrade: "none", ...(Origin && { Origin }) } })).status;
    expect(await open("https://other.t.dev")).toBe(403);
    expect(await open()).toBe(403);
    // Past the check: the Hub says it isn't a WebSocket.
    expect(await open("https://t.dev")).toBe(426);
  });
});

describe("who is who", () => {
  it("doesn't go by login: who takes over your old one gets neither your data nor a session", async () => {
    await app1.signIn(ALICE);
    const impostor = { id: 666, login: "alice" };
    accounts.set("token-alice", impostor);
    const res = await app1.request("/auth/callback?code=alice&state=s", { headers: { Cookie: "__Host-oauth-state=s" } });
    expect(res.headers.get("Location")).toBe("/signin?reason=denied");
  });

  it("keeps one person's tokens out of another's Hub", async () => {
    const tokens = { ...BOB, access: "t", accessExpiresAt: 0, refresh: null, refreshExpiresAt: null };
    await expect(app1.at("user:1").hub.saveTokens(tokens)).rejects.toThrow("another user's");
    expect(app1.at("user:1").storage.data.has("tokens")).toBe(false);
  });

  it("takes over the history kept by login, but only if its own token is yours", async () => {
    const old = app1.at("login:alice").storage;
    const before = { login: "alice", access: "old-token", accessExpiresAt: 0, refresh: null, refreshExpiresAt: null };
    await old.put({ tokens: before, scores: [{ at: 1, value: 42 }] });
    // It was someone else's: they gave the login up, and Alice took it.
    accounts.set("old-token", { id: 666, login: "someone-new" });
    await app1.signIn(ALICE);
    expect(app1.at("user:1").storage.data.has("scores")).toBe(false);

    accounts.set("old-token", ALICE);
    await app1.signIn(ALICE);
    expect(app1.at("user:1").storage.data.get("scores")).toEqual([{ at: 1, value: 42 }]);
    expect(app1.at("user:1").storage.data.get("tokens")).toMatchObject({ id: 1, access: "token-alice" });
    expect(old.data.size).toBe(0);
  });
});
