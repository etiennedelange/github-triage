import { HIDDEN_CHECKS } from "@/lib/triage";

// GitHub HTTP with no env reads: callers (the Hub Durable Object) pass the token.

export const DEFAULT_API = "https://api.github.com";

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

/** The budget is spent (or GitHub asked us to slow down): asking again before `resetAt` only fails. */
export class RateLimitError extends GitHubError {
  constructor(
    message: string,
    status: number,
    /** Epoch ms. */
    readonly resetAt: number,
  ) {
    super(message, status);
    this.name = "RateLimitError";
  }
}

/** When to ask again after a rate-limit answer. Without a usable time GitHub says to wait a minute. */
function rateLimitReset(headers: Headers, now = Date.now()): number {
  const minute = now + 60_000;
  const wait = Number(headers.get("retry-after"));
  if (wait > 0) return now + wait * 1000;
  const reset = headers.get("x-ratelimit-remaining") === "0" ? Number(headers.get("x-ratelimit-reset")) * 1000 : 0;
  return reset > now ? reset : minute;
}

export type GitHubAuth = {
  token: string;
  /** GraphQL's budget is spent until then (epoch ms): fail without asking. REST has its own budget. */
  graphqlPausedUntil?: number;
  api?: string;
  /** Answers instead of the network: the fake GitHub in src/mock. */
  fetch?: typeof fetch;
};

function headers(token: string, accept = "application/vnd.github+json"): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: accept,
    "X-GitHub-Api-Version": "2022-11-28",
    // Required by GitHub; runtimes like Workers don't add one.
    "User-Agent": "repo-refinery",
  };
}

const base = (api?: string) => (api ?? DEFAULT_API).replace(/\/$/, "");

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

async function request<T>({ token, api, fetch: send = fetch }: GitHubAuth, method: Method, path: string, body?: unknown): Promise<T> {
  const res = await send(`${base(api)}${path}`, {
    method,
    headers: headers(token),
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new GitHubError(body.message ?? res.statusText, res.status);
  }
  // A delete answers 204, and some writes an empty 201 or 202.
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** A GET, or a POST when `body` is given. */
export const rest = <T>(auth: GitHubAuth, path: string, body?: unknown): Promise<T> =>
  request<T>(auth, body === undefined ? "GET" : "POST", path, body);

/** A file as it is, up to 100 MB; as JSON GitHub stops at 1 MB. */
export async function raw({ token, api, fetch: send = fetch }: GitHubAuth, path: string): Promise<string> {
  const res = await send(`${base(api)}${path}`, { headers: headers(token, "application/vnd.github.raw+json"), cache: "no-store" });
  if (!res.ok) throw new GitHubError(res.statusText, res.status);
  return res.text();
}

/** A write, never retried. */
export const write = <T = void>(auth: GitHubAuth, method: Exclude<Method, "GET">, path: string, body?: unknown): Promise<T> =>
  request<T>(auth, method, path, body);

/** GitHub's own "try again": it gave up on a query (at about 10 seconds) or was briefly unavailable. */
const TRANSIENT = new Set([502, 503, 504]);
const RETRY_DELAY_MS = 500;

/**
 * Queries only, so a transient failure is retried once. `partial`: return whatever data came back alongside errors, for batched lookups where one
 * missing repo or item (deleted, no access) shouldn't sink the rest.
 */
export async function graphql<T>(
  { token, api, fetch: request = fetch, graphqlPausedUntil = 0 }: GitHubAuth,
  query: string,
  variables: Record<string, unknown>,
  { partial = false, onErrors }: { partial?: boolean; onErrors?: (errors: GraphQLErrorEntry[]) => void } = {},
): Promise<T> {
  if (graphqlPausedUntil > Date.now())
    throw new RateLimitError("API rate limit exceeded; waiting for it to reset.", 200, graphqlPausedUntil);
  const send = () =>
    request(`${base(api)}/graphql`, {
      method: "POST",
      headers: headers(token),
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    });
  // The query's name, timing and GitHub's own message only: variables and tokens stay out of the logs.
  const name = query.match(/query\s+(\w+)/)?.[1] ?? "unnamed";
  const started = Date.now();
  const failed = (message: string, status: number) => {
    console.error(`github: ${name} failed (${status}) after ${Date.now() - started}ms: ${message.slice(0, 500)}`);
    return /rate limit/i.test(message)
      ? new RateLimitError(message, status, rateLimitReset(res.headers))
      : new GitHubError(message, status);
  };
  let res = await send();
  if (TRANSIENT.has(res.status)) {
    console.warn(`github: ${name} got ${res.status} after ${Date.now() - started}ms, retrying once`);
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    res = await send();
  }
  const body = (await res.json().catch(() => ({}))) as {
    data?: T;
    errors?: GraphQLErrorEntry[];
    message?: string;
  };
  if (!res.ok) throw failed(body.message ?? res.statusText, res.status);
  if (body.data && body.errors) body.errors = body.errors.filter((e) => !markHiddenChecks(body.data, e));
  if (body.errors?.length && !(partial && body.data)) throw failed(describeErrors(body.errors), 200);
  const left = res.headers.get("x-ratelimit-remaining");
  console.log(`github: ${name} took ${Date.now() - started}ms${left ? `, quota left ${left}` : ""}`);
  if (body.errors?.length) onErrors?.(body.errors);
  return body.data as T;
}

/**
 * A fine-grained token can't read checks, and one private pull request that has some would fail its whole list.
 * The result is marked instead, so nobody takes it for "no checks". True if `e` was about that.
 */
function markHiddenChecks(data: unknown, e: GraphQLErrorEntry): boolean {
  const at = e.path?.indexOf("statusCheckRollup") ?? -1;
  if (at < 0 || !/not accessible/i.test(e.message)) return false;
  let node = data as Record<string | number, unknown> | null | undefined;
  for (const key of e.path!.slice(0, at)) node = node?.[key] as typeof node;
  if (node) node.statusCheckRollup = { state: HIDDEN_CHECKS };
  return true;
}

export type GraphQLErrorEntry = { message: string; path?: (string | number)[] };

/** One line per distinct message, with a few of the fields it hit: GitHub repeats it per node. */
export function describeErrors(errors: GraphQLErrorEntry[]): string {
  const byMessage = new Map<string, string[]>();
  for (const e of errors) byMessage.set(e.message, [...(byMessage.get(e.message) ?? []), ...(e.path ? [e.path.join(".")] : [])]);
  return [...byMessage]
    .map(([message, paths]) => {
      if (!paths.length) return message;
      const shown = paths.slice(0, 3).join(", ");
      return `${message} (${errors.filter((e) => e.message === message).length}×, at ${shown}${paths.length > 3 ? ", …" : ""})`;
    })
    .join("; ");
}

/** Run tasks with bounded concurrency so a big account doesn't trip secondary rate limits. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = Array.from<R>({ length: items.length });
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
