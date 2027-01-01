// Sign in with the GitHub App's OAuth flow. Plain fetch handlers, so they run in the Worker
// entry before the app and are testable without a runtime.

import { z } from "zod";

import type { SignInReason } from "@/lib/signin";

import { randomToken, signSession, verifySession } from "./crypto";
import { allowedUsers, type UserId } from "./env";
import { parseTokenResponse, requestToken, type StoredTokens } from "./tokens";

export type AuthEnv = {
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  ALLOWED_USER_IDS: string;
  GITHUB_API_URL?: string;
};

export type AuthDeps = {
  saveTokens(tokens: StoredTokens): Promise<void>;
  signOut(): Promise<void>;
  fetch?: typeof fetch;
  now?: () => number;
};

const SESSION_COOKIE = "__Host-session";
const STATE_COOKIE = "__Host-oauth-state";
const SESSION_DAYS = 30;

function readCookie(req: Request, name: string): string | undefined {
  for (const part of req.headers.get("Cookie")?.split(";") ?? []) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
}

const cookie = (name: string, value: string, maxAge: number) =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const account = z.object({ id: z.number().int().positive(), login: z.string().min(1) });

/** The signed-in user's ID, if the session cookie is valid and they're still on the allowlist. */
export async function sessionUser(
  req: Request,
  env: Pick<AuthEnv, "SESSION_SECRET" | "ALLOWED_USER_IDS">,
  now = Date.now(),
): Promise<UserId | null> {
  const user = await verifySession(env.SESSION_SECRET, readCookie(req, SESSION_COOKIE), now);
  return user && allowedUsers(env).includes(user) ? user : null;
}

/** Page loads go to the sign-in screen; everything else (fetches, sockets, server actions) gets a 401. */
export function unauthenticated(req: Request): Response {
  return wantsPage(req) ? Response.redirect(new URL("/signin", req.url).toString(), 302) : new Response("Unauthorized", { status: 401 });
}

export const wantsPage = (req: Request) => req.method === "GET" && (req.headers.get("Accept") ?? "").includes("text/html");

/** Back to the sign-in screen, which says what happened (src/marketing/signin.tsx). */
const toSignIn = (reason: SignInReason, clear: string) =>
  new Response(null, { status: 303, headers: { Location: `/signin?reason=${reason}`, "Set-Cookie": cookie(clear, "", 0) } });

/** Handles /auth/*; null for any other path. */
export async function handleAuth(req: Request, env: AuthEnv, deps: AuthDeps): Promise<Response | null> {
  const url = new URL(req.url);
  const now = deps.now ?? Date.now;
  const fetchFn = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  switch (url.pathname) {
    case "/auth/login": {
      const state = randomToken();
      const authorize = new URL("https://github.com/login/oauth/authorize");
      authorize.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
      authorize.searchParams.set("redirect_uri", `${url.origin}/auth/callback`);
      authorize.searchParams.set("state", state);
      return new Response(null, {
        status: 302,
        headers: { Location: authorize.toString(), "Set-Cookie": cookie(STATE_COOKIE, state, 600) },
      });
    }

    case "/auth/callback": {
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      // You pressed Cancel on GitHub.
      if (url.searchParams.get("error") === "access_denied") return toSignIn("cancelled", STATE_COOKIE);
      if (!code || !state || state !== readCookie(req, STATE_COOKIE)) {
        return toSignIn("expired", STATE_COOKIE);
      }
      const exchange = await requestToken(
        { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
        { code, redirect_uri: `${url.origin}/auth/callback` },
        fetchFn,
      );
      const tokens = exchange.ok ? parseTokenResponse(exchange.body, { id: 0, login: "" }, now()) : null;
      if (!tokens) return toSignIn("failed", STATE_COOKIE);

      const api = (env.GITHUB_API_URL || "https://api.github.com").replace(/\/$/, "");
      const me = await fetchFn(`${api}/user`, {
        headers: { Authorization: `Bearer ${tokens.access}`, Accept: "application/vnd.github+json", "User-Agent": "github-triage" },
      });
      const who = account.safeParse(me.ok ? await me.json() : null);
      if (!who.success) return toSignIn("failed", STATE_COOKIE);
      const user = String(who.data.id);
      if (!allowedUsers(env).includes(user)) return toSignIn("denied", STATE_COOKIE);

      await deps.saveTokens({ ...tokens, ...who.data });
      const session = await signSession(env.SESSION_SECRET, user, now() + SESSION_DAYS * 86_400_000);
      const headers = new Headers({ Location: "/" });
      headers.append("Set-Cookie", cookie(SESSION_COOKIE, session, SESSION_DAYS * 86_400));
      headers.append("Set-Cookie", cookie(STATE_COOKIE, "", 0));
      return new Response(null, { status: 302, headers });
    }

    case "/auth/logout": {
      // POST only, so a stray link or prefetch can't sign you out.
      if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST" } });
      await deps.signOut();
      return toSignIn("signed-out", SESSION_COOKIE);
    }

    default:
      return null;
  }
}
