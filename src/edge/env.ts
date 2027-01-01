import type { Hub } from "./hub";

/** Worker bindings: generated ones (cloudflare-env.d.ts) plus the secrets wrangler can't see. */
export type EdgeEnv = Omit<CloudflareEnv, "HUB"> & {
  HUB: DurableObjectNamespace<Hub>;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  GITHUB_WEBHOOK_SECRET: string;
  SESSION_SECRET: string;
  /** Comma-separated GitHub user IDs allowed to sign in. IDs, because a login can be given up and taken by someone else. */
  ALLOWED_USER_IDS: string;
  TRIAGE_OWNERS?: string;
  TRIAGE_MAX_REPOS?: string;
  GITHUB_API_URL?: string;
  /** "1" answers every GitHub call with made-up data, and needs no sign-in or secrets: previews and `pnpm demo`. */
  MOCK_GITHUB?: string;
  /** Keeps the made-up data still: nothing happens by itself while the screenshots are taken. */
  MOCK_STILL?: string;
  /** Claude's reviews in "What changed" (README): the agent, its environment, and a way to sign in. Off without them. */
  CLAUDE_AGENT_ID?: string;
  CLAUDE_ENVIRONMENT_ID?: string;
  /** Workload Identity Federation: signs requests to Anthropic without a stored key. */
  CLAUDE?: Pick<Fetcher, "fetch">;
  /** Where the binding can't be used, such as local development. */
  ANTHROPIC_API_KEY?: string;
  /** Local development only, when no GitHub App is configured (`.dev.vars`). */
  GITHUB_TOKEN?: string;
};

/** A GitHub user ID, or "local" and "mock" where nobody signs in. */
export type UserId = string;
const isUserId = (user: string) => /^[1-9]\d*$/.test(user);

/** The name of the one Hub that holds this person's data. Only a user ID can name a person's. */
export const hubName = (user: UserId) => (isUserId(user) ? `user:${user}` : `login:${user}`);
export const hubFor = (env: Pick<EdgeEnv, "HUB">, user: UserId) => env.HUB.get(env.HUB.idFromName(hubName(user)));
/** Where a login's data was before Hubs went by user ID. See Hub.adoptByLogin. */
export const hubByLogin = (env: Pick<EdgeEnv, "HUB">, login: string) => env.HUB.get(env.HUB.idFromName(`login:${login.toLowerCase()}`));

/** Who may sign in. Anything that isn't an ID, such as a login left over from before, lets nobody in. */
export const allowedUsers = (env: Pick<EdgeEnv, "ALLOWED_USER_IDS">): UserId[] => splitList(env.ALLOWED_USER_IDS).filter(isUserId);

/** Wins over any credentials that are also set, so a mocked deployment never reaches GitHub. */
export const isMocked = (env: Pick<EdgeEnv, "MOCK_GITHUB">) => env.MOCK_GITHUB === "1";

export const splitList = (s: string | undefined) =>
  (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
