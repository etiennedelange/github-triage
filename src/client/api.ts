// The browser's side of the API: a Hono RPC client (typed from src/worker/index.ts) and
// TanStack Query hooks. TanStack Query does what Next's server rendering + cache did for
// the UI: fetch once, share across components, refetch on Refresh.

import { QueryClient, useQuery } from "@tanstack/react-query";
import { hc, type ClientResponse } from "hono/client";

import type { ApiType } from "@/worker";

export const api = hc<ApiType>("/api");

export const queryClient = new QueryClient({
  defaultOptions: {
    // The Hub decides freshness (a minute for the inbox); live updates cover the rest.
    queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

/** A 401 means the session ended: go sign in again rather than render an error. */
async function json<T>(res: ClientResponse<T>): Promise<T> {
  if (res.status === 401) {
    window.location.assign("/auth/login");
    return new Promise<never>(() => {});
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export const useSession = () =>
  useQuery({ queryKey: ["session"], queryFn: async () => json(await api.session.$get()), staleTime: Infinity });

/**
 * The deployed build, checked on focus and every few minutes. The live socket reports it too, but
 * only when it reconnects, and a reconnect during a deploy can still reach the old version.
 */
export const useDeployedBuild = () =>
  useQuery({
    queryKey: ["version"],
    queryFn: async () => json(await api.version.$get()),
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
  });

export const useInbox = () => useQuery({ queryKey: ["inbox"], queryFn: async () => json(await api.inbox.$get()) });

/** Stars arrive live (a webhook invalidates this); follows have no webhook, so poll for them. */
export const useActivity = () =>
  useQuery({ queryKey: ["activity"], queryFn: async () => json(await api.activity.$get()), refetchInterval: 5 * 60_000 });

/** Push and PR-closed webhooks invalidate this over the live socket. */
export const useBranches = () => useQuery({ queryKey: ["branches"], queryFn: async () => json(await api.branches.$get()) });

export const useRateLimits = () =>
  useQuery({ queryKey: ["rate-limits"], queryFn: async () => json(await api["rate-limits"].$get()), refetchInterval: 60_000 });

/** While the first background scan runs, poll until it lands instead of making you reload. */
export const useSecurity = () =>
  useQuery({
    queryKey: ["security"],
    queryFn: async () => json(await api.security.$get()),
    refetchInterval: (q) => (q.state.data && !q.state.data.ok && q.state.data.error.kind === "scanning" ? 5_000 : false),
  });

/**
 * Refresh: the Hub refetches the inbox, stars and stale branches from GitHub and returns them. The security scan isn't
 * redone (it's expensive and runs on its own schedule), but the stored one is reread: it may
 * have finished, or dropped a deleted repo, since this tab loaded it.
 */
export async function refreshAll(): Promise<void> {
  const [inbox, activity, branches] = await Promise.all([
    api.refresh.$post().then(json),
    api.activity.$post().then(json),
    api.branches.$post().then(json),
  ]);
  queryClient.setQueryData(["inbox"], inbox);
  queryClient.setQueryData(["activity"], activity);
  queryClient.setQueryData(["branches"], branches);
  await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === "rate-limits" || q.queryKey[0] === "security" });
}

// ---------- Fix with Claude ----------

/**
 * Runs you started. Webhooks push changes over the live socket; while Claude is still picking
 * one up or working, poll too, since the Hub then checks GitHub itself (local mode has no webhooks).
 */
export const useClaudeRuns = () =>
  useQuery({
    queryKey: ["claude"],
    queryFn: async () => json(await api.claude.$get()),
    refetchInterval: (q) => {
      const runs = q.state.data?.ok ? Object.values(q.state.data.data) : [];
      return runs.some((r) => r.state === "requested" || r.state === "working") ? 30_000 : false;
    },
  });

/** Asked when the popover opens, and at most once a minute per repo. */
export const useClaudeSetup = (repo: string, enabled: boolean) =>
  useQuery({
    queryKey: ["claude-setup", repo],
    queryFn: async () => json(await api.claude.setup.$get({ query: { repo } })),
    enabled,
  });

export async function requestClaude(repo: string, number: number, body: string) {
  const res = await api.claude.$post({ json: { repo, number, body } });
  // A 400 carries zod's message as text; show it rather than a status line.
  if (res.status === 400) return { ok: false as const, error: { kind: "unexpected" as const, message: await res.text() } };
  const result = await json(res);
  if (result.ok) await queryClient.invalidateQueries({ queryKey: ["claude"] });
  return result;
}

/** What Claude has said about the garden (species, wilt lines, weeding, the walk), and the setting. */
export const useGardenNotes = () =>
  useQuery({
    queryKey: ["garden"],
    queryFn: async () => json(await api.garden.$get()),
    // The walk note is today's only: look again now and then, so it goes at midnight.
    refetchInterval: 15 * 60_000,
  });

/** Turns Claude in the garden on or off; on sends this browser's time zone, for the morning walk. */
export async function setGardenClaude(on: boolean) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const result = await json(await api.garden.claude.$put({ json: { on, timeZone } }));
  if (result.ok) queryClient.setQueryData(["garden"], result);
  else await queryClient.invalidateQueries({ queryKey: ["garden"] });
  return result.ok;
}
