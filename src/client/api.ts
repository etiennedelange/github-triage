// The browser's side of the API: a Hono RPC client (typed from src/worker/index.ts) and
// TanStack Query hooks. TanStack Query does what Next's server rendering + cache did for
// the UI: fetch once, share across components, refetch on Refresh.

import { notifyManager, QueryClient, useQuery } from "@tanstack/react-query";
import { hc, type ClientResponse } from "hono/client";

import type { BranchReport } from "@/lib/github/branches";
import type { Inbox } from "@/lib/github/inbox";
import type { Result } from "@/lib/github/result";
import type { Reading, Score } from "@/lib/score";
import { newest, type Snapshot } from "@/lib/snapshot";
import type { SecurityAlert } from "@/lib/triage";
import type { ApiType } from "@/worker";

export const api = hc<ApiType>("/api");

export const queryClient = new QueryClient({
  defaultOptions: {
    // The Hub decides freshness (a minute for the inbox); live updates cover the rest.
    queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

/** A 401 means the session ended: go sign in again rather than render an error. */
export async function json<T>(res: ClientResponse<T>): Promise<T> {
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

const current = <T extends Snapshot>(key: string) => queryClient.getQueryData<Result<T>>([key]);

/**
 * The first load shows what the Hub has stored at once, however old, then waits for GitHub's
 * answer (seconds) with that on screen. Later loads just wait: there's something up already.
 */
async function loadSnapshot<T extends Snapshot>(key: string, get: (query: { stored?: "1" }) => Promise<Result<T>>): Promise<Result<T>> {
  if (!current<T>(key)?.ok) {
    const first = await get({ stored: "1" });
    if (!first.ok || !first.data.outdated) return first;
    queryClient.setQueryData([key], first);
  }
  try {
    const next = await get({});
    return newest(current<T>(key), next);
  } catch (err) {
    // Our own server didn't answer: keep what's shown, and say it's old.
    const shown = current<T>(key);
    if (!shown?.ok) throw err;
    const stale = { kind: "unexpected" as const, message: err instanceof Error ? err.message : String(err) };
    return { ok: true, data: { ...shown.data, outdated: undefined, stale } };
  }
}

/**
 * Whether to keep asking: you see an old snapshot while GitHub is failing, or nothing at all because
 * its quota is spent. Until that resets the Hub answers without asking GitHub.
 */
const retrying = (result: Result<Snapshot> | undefined) => !!(result?.ok ? result.data.stale : result?.error.resetAt);

export const useInbox = () =>
  useQuery({
    queryKey: ["inbox"],
    queryFn: () => loadSnapshot<Inbox>("inbox", async (query) => json(await api.inbox.$get({ query }))),
    refetchInterval: (q) => (retrying(q.state.data) ? 30_000 : false),
  });

/** Stars arrive live (a webhook invalidates this); follows have no webhook, so poll for them. */
export const useActivity = () =>
  useQuery({ queryKey: ["activity"], queryFn: async () => json(await api.activity.$get()), refetchInterval: 5 * 60_000 });

/** Push and PR-closed webhooks invalidate this over the live socket. */
export const useBranches = () =>
  useQuery({
    queryKey: ["branches"],
    queryFn: () => loadSnapshot<BranchReport>("branches", async (query) => json(await api.branches.$get({ query }))),
    refetchInterval: (q) => (retrying(q.state.data) ? 60_000 : false),
  });

export const useRateLimits = () =>
  useQuery({ queryKey: ["rate-limits"], queryFn: async () => json(await api["rate-limits"].$get()), refetchInterval: 60_000 });

/** What the overall score has been. Kept by the Hub; GitHub isn't asked. */
export const useScores = () => useQuery({ queryKey: ["score"], queryFn: async () => json(await api.score.$get()) });

export async function recordScore(score: Score): Promise<void> {
  const log: Result<Reading[]> = await json(await api.score.$post({ json: score }));
  if (log.ok) queryClient.setQueryData(["score"], log);
}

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
/** `onFresh` runs in the same batch as the new data, so what it sets renders with the new rows. */
export async function refreshAll(onFresh?: () => void): Promise<void> {
  const [inbox, activity, branches] = await Promise.all([
    api.refresh.$post().then(json),
    api.activity.$post().then(json),
    api.branches.$post().then(json),
    queryClient.invalidateQueries({ queryKey: ["security"] }),
  ]);
  notifyManager.batch(() => {
    queryClient.setQueryData(["inbox"], newest(current<Inbox>("inbox"), inbox));
    queryClient.setQueryData(["activity"], activity);
    queryClient.setQueryData(["branches"], newest(current<BranchReport>("branches"), branches));
    if (onFresh) notifyManager.schedule(onFresh);
  });
  void queryClient.invalidateQueries({ queryKey: ["rate-limits"] });
}

/**
 * Catch up after missing live updates. Unlike Refresh it takes what the Hub has if that's current,
 * so several tabs, or a page still loading, cost GitHub one read. The first round joins a load
 * already under way; if something changed after that one started, the second gets it.
 */
export async function catchUp(): Promise<void> {
  const keys = ["inbox", "activity", "branches", "security"];
  for (let round = 0; round < 2; round++) {
    await Promise.all(keys.map((key) => queryClient.refetchQueries({ queryKey: [key], type: "active" }, { cancelRefetch: false })));
  }
}

// ---------- One item, for the inspector ----------

/** Asked again once the item changes (`version`), and kept while you move up and down the list. */
const detail = <T>(id: string, version: string, enabled: boolean, get: () => Promise<T>) => ({
  queryKey: ["detail", id, version],
  queryFn: get,
  enabled,
  staleTime: 5 * 60_000,
});

export const usePrDetail = (pr: { url: string; repo: string; number: number; updatedAt: string; checks: string }, enabled: boolean) =>
  useQuery(
    detail(pr.url, `${pr.updatedAt} ${pr.checks}`, enabled, async () =>
      json(await api.pr.$get({ query: { repo: pr.repo, number: String(pr.number) } })),
    ),
  );

export const useIssueDetail = (issue: { url: string; repo: string; number: number; updatedAt: string }, enabled: boolean) =>
  useQuery(
    detail(issue.url, issue.updatedAt, enabled, async () =>
      json(await api.issue.$get({ query: { repo: issue.repo, number: String(issue.number) } })),
    ),
  );

export const useAlertDetail = (alert: SecurityAlert, enabled: boolean) =>
  useQuery(
    detail(alert.url, "", enabled, async () =>
      json(await api.alert.$get({ query: { repo: alert.repo, source: alert.source, number: String(alert.number) } })),
    ),
  );

export const useAssignees = (repo: string) =>
  useQuery({
    queryKey: ["assignees", repo],
    queryFn: async () => json(await api.assignees.$get({ query: { repo } })),
    staleTime: Infinity,
  });

/** A branch you just deleted, gone from the list without asking for all of it again. */
export const dropBranch = (repo: string, name: string) =>
  queryClient.setQueryData<Result<BranchReport>>(["branches"], (now) =>
    now?.ok ? { ok: true, data: { ...now.data, branches: now.data.branches.filter((b) => b.repo !== repo || b.name !== name) } } : now,
  );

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
