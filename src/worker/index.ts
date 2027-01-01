// The Worker: GitHub sign-in, the webhook, the live socket and a small JSON API, all on
// Hono. It never renders HTML; the React app is static files it serves behind the session.

import { Hono, type Context } from "hono";
import { csrf } from "hono/csrf";
import { validator } from "hono/validator";
import { z } from "zod";

import { handleAuth, sessionUser, unauthenticated, wantsPage } from "@/edge/auth";
import { verifyWebhook } from "@/edge/crypto";
import { allowedUsers, hubFor, isMocked, type EdgeEnv, type UserId } from "@/edge/env";
import { pushSubscription } from "@/edge/push";
import { actionRequest, repoName } from "@/lib/actions";
import { PERIODS } from "@/lib/recap";
import { CAUSE_IDS } from "@/lib/score";

export { Hub } from "@/edge/hub";

type AppEnv = { Bindings: EdgeEnv; Variables: { user: UserId } };

/** The signed-in user's Hub. The user comes from the session alone: nothing in a request can name another's. */
const hub = (c: Context<AppEnv>) => hubFor(c.env, c.get("user"));

/** Local development runs without a GitHub App: allowed only on this machine, never deployed. */
const isLocalhost = (url: string) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);

const claudeRequest = z.object({ repo: repoName, number: z.number().int().positive(), body: z.string().trim().min(1).max(10_000) });

/** Validates with zod; a bad request is a 400 with zod's message. */
const parse =
  <S extends z.ZodType>(schema: S) =>
  (value: unknown, c: { text: (t: string, s: 400) => Response }) => {
    const r = schema.safeParse(value);
    return r.success ? (r.data as z.output<S>) : c.text(z.prettifyError(r.error), 400);
  };

const subjectQuery = parse(z.object({ repo: repoName, number: z.coerce.number().int().positive() }));
const alertQuery = parse(
  z.object({
    repo: repoName,
    number: z.coerce.number().int().positive(),
    source: z.enum(["dependabot", "code-scanning", "secret-scanning"]),
  }),
);
const repoQuery = parse(z.object({ repo: repoName }));

const recapQuery = parse(z.object({ days: z.coerce.number().pipe(z.literal(PERIODS)) }));

/** The score, and what was open per cause and repo. */
const scoreReading = z.object({
  value: z.number().min(0).max(100),
  counts: z.partialRecord(z.enum(CAUSE_IDS), z.record(z.string().max(200), z.number().int().positive())),
});

/** `?stored=1`: answer with what's stored, however old, rather than wait for GitHub. */
const storedQuery = parse(z.object({ stored: z.literal("1").optional() }));

// The typed API the browser calls (see src/client/api.ts): each route is one Hub call.
const api = new Hono<AppEnv>()
  // Only /api/action and /api/claude write to GitHub. SameSite=Lax covers signed-in mode; local mode has no
  // session, so without this any page open in your browser could post a form here.
  .use(csrf())
  // One person's data: no cache may keep it, and a tab that was opened as someone else finds out (src/client/api.ts).
  .use(async (c, next) => {
    await next();
    if (c.res.status === 101) return;
    c.header("Cache-Control", "private, no-store");
    c.header("X-User", c.get("user"));
  })
  .get("/session", (c) => c.json({ oauth: !isMocked(c.env) && Boolean(c.env.GITHUB_CLIENT_ID) }))
  .get("/version", (c) => c.json({ build: __BUILD_ID__ }))
  .get("/inbox", validator("query", storedQuery), async (c) =>
    c.json(await hub(c).getInbox({ stored: c.req.valid("query").stored === "1" })),
  )
  .get("/security", async (c) => c.json(await hub(c).getSecurity()))
  .get("/activity", async (c) => c.json(await hub(c).getActivity()))
  .post("/activity", async (c) => c.json(await hub(c).getActivity(true)))
  .get("/branches", validator("query", storedQuery), async (c) =>
    c.json(await hub(c).getBranches({ stored: c.req.valid("query").stored === "1" })),
  )
  .post("/branches", async (c) => c.json(await hub(c).getBranches({ force: true })))
  .get("/workflows", validator("query", storedQuery), async (c) =>
    c.json(await hub(c).getWorkflows({ stored: c.req.valid("query").stored === "1" })),
  )
  .post("/workflows", async (c) => c.json(await hub(c).getWorkflows({ force: true })))
  .get("/workflows/jobs", async (c) => c.json(await hub(c).getWorkflowJobs()))
  .get("/rate-limits", async (c) => c.json(await hub(c).getRateLimits()))
  .post("/refresh", async (c) => c.json(await hub(c).getInbox({ force: true })))
  // One item, for the inspector.
  .get("/pr", validator("query", subjectQuery), async (c) => {
    const { repo, number } = c.req.valid("query");
    return c.json(await hub(c).getPrDetail(repo, number));
  })
  // Whether a Dependabot pull request is safe to merge.
  .get("/update", validator("query", subjectQuery), async (c) => {
    const { repo, number } = c.req.valid("query");
    return c.json(await hub(c).getUpdate(repo, number));
  })
  .get("/issue", validator("query", subjectQuery), async (c) => {
    const { repo, number } = c.req.valid("query");
    return c.json(await hub(c).getIssueDetail(repo, number));
  })
  .get("/alert", validator("query", alertQuery), async (c) => {
    const { repo, source, number } = c.req.valid("query");
    return c.json(await hub(c).getAlertDetail(repo, source, number));
  })
  .get("/assignees", validator("query", repoQuery), async (c) => c.json(await hub(c).getAssignees(c.req.valid("query").repo)))
  .post("/action", validator("json", parse(actionRequest)), async (c) => c.json(await hub(c).act(c.req.valid("json"))))
  // What changed over a period. Reading it costs nothing; making one asks GitHub, and Claude if it's set up.
  .get("/recap", validator("query", recapQuery), async (c) => c.json(await hub(c).getRecap(c.req.valid("query").days)))
  .post("/recap", validator("query", recapQuery), async (c) => c.json(await hub(c).startRecap(c.req.valid("query").days)))
  // The browser works the score out from its live list; the Hub only remembers it. Neither asks GitHub.
  .get("/score", async (c) => c.json(await hub(c).getScores()))
  .post("/score", validator("json", parse(scoreReading)), async (c) => c.json(await hub(c).recordScore(c.req.valid("json"))))
  .get("/claude", async (c) => c.json(await hub(c).getClaudeRuns()))
  .get("/claude/setup", validator("query", repoQuery), async (c) => c.json(await hub(c).claudeSetup(c.req.valid("query").repo)))
  .post("/claude", validator("json", parse(claudeRequest)), async (c) => {
    const { repo, number, body } = c.req.valid("json");
    return c.json(await hub(c).requestClaude(repo, number, body));
  })
  // Desktop notifications: the key to subscribe with, then this browser's subscription.
  .get("/push", async (c) => c.json({ key: await hub(c).pushKey() }))
  .post("/push", validator("json", parse(z.object({ subscription: pushSubscription, test: z.boolean() }))), async (c) => {
    const { subscription, test } = c.req.valid("json");
    return c.json(await hub(c).subscribePush(subscription, new URL(c.req.url).origin, test));
  })
  .delete("/push", validator("json", parse(z.object({ endpoint: z.string() }))), async (c) => {
    await hub(c).unsubscribePush(c.req.valid("json").endpoint);
    return c.body(null, 204);
  })
  .get("/live", (c) => {
    // Browsers let any page open a socket, and send the cookie along from other sites on the same domain.
    const origin = c.req.header("Origin");
    const signedIn = !isMocked(c.env) && Boolean(c.env.GITHUB_CLIENT_ID);
    if (signedIn && origin !== new URL(c.req.url).origin) return c.text("Forbidden", 403);
    return hub(c).fetch(c.req.raw);
  });

export type ApiType = typeof api;

const app = new Hono<AppEnv>();

// Public, but only GitHub can sign it.
app.post("/api/github/webhook", async (c) => {
  const body = await c.req.text();
  if (!(await verifyWebhook(c.env.GITHUB_WEBHOOK_SECRET, body, c.req.header("X-Hub-Signature-256") ?? null))) {
    return c.text("Bad signature", 401);
  }
  // Ack immediately; GitHub times out deliveries after 10s. Every allowed user's Hub is asked, and keeps only what that
  // user can read on GitHub (src/edge/access.ts).
  const [delivery, event, payload] = [c.req.header("X-GitHub-Delivery") ?? "", c.req.header("X-GitHub-Event") ?? "", JSON.parse(body)];
  for (const user of allowedUsers(c.env)) c.executionCtx.waitUntil(hubFor(c.env, user).webhook(delivery, event, payload));
  return c.body(null, 202);
});

// Files with nothing private in them. The service worker's update check would fail on a sign-in redirect.
for (const file of ["/sw.js", "/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", "/og-image.png"]) {
  app.get(file, (c) => c.env.ASSETS.fetch(c.req.raw));
}
// Scripts, styles, fonts and the landing page's pictures: the source is public, your data only comes from /api.
app.get("/assets/*", async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  // A file from an older build: the SPA fallback would answer with a page.
  return res.headers.get("Content-Type")?.includes("text/html") ? c.notFound() : res;
});

/** The landing page, for anyone. */
const landing = (c: Context<AppEnv>) => c.env.ASSETS.fetch(new Request(new URL("/welcome", c.req.url), c.req.raw));
app.get("/welcome", landing);

app.get("/signin", async (c) => {
  // Previews show the screen too, though there's nobody to sign in.
  const signedIn = !isMocked(c.env) && c.env.GITHUB_CLIENT_ID && (await sessionUser(c.req.raw, c.env));
  return signedIn ? c.redirect("/") : c.env.ASSETS.fetch(c.req.raw);
});

app.all("/auth/*", async (c) => {
  // Nobody to sign in: made-up data, or your own token on this machine.
  if (isMocked(c.env) || (!c.env.GITHUB_CLIENT_ID && isLocalhost(c.req.url))) return c.redirect("/");
  const res = await handleAuth(c.req.raw, c.env, {
    saveTokens: (t) => hubFor(c.env, String(t.id)).saveTokens(t),
    signOut: async () => {
      const user = await sessionUser(c.req.raw, c.env);
      if (user) await hubFor(c.env, user).signOut();
    },
  });
  return res ?? c.notFound();
});

// Everything else, the app's page and its API, needs a session.
app.use("*", async (c, next) => {
  // Made-up data only, so previews are open to anyone with the link.
  if (isMocked(c.env)) {
    c.set("user", "mock");
    return next();
  }
  if (!c.env.GITHUB_CLIENT_ID) {
    if (!isLocalhost(c.req.url)) return c.text("GitHub sign-in isn't configured (GITHUB_CLIENT_ID).", 500);
    c.set("user", "local");
    return next();
  }
  const user = await sessionUser(c.req.raw, c.env);
  if (!user) {
    const { pathname, search } = new URL(c.req.url);
    // The bare address is what people pass on; a link into the app means you have an account.
    return pathname === "/" && !search && wantsPage(c.req.raw) ? landing(c) : unauthenticated(c.req.raw);
  }
  c.set("user", user);
  return next();
});

// A subscription is a URL the Hub then posts to: not something to offer visitors who haven't signed in.
app.use("/api/push", (c, next) => (isMocked(c.env) ? Promise.resolve(c.text("Notifications are off in previews", 403)) : next()));

app.route("/api", api);

// The SPA: static files, with index.html for any other path (wrangler.jsonc `not_found_handling`).
app.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
