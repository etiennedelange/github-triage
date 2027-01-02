// The browser's side of the API: a Hono RPC client (typed from src/worker/index.ts) and
// TanStack Query hooks. TanStack Query does what Next's server rendering + cache did for
// the UI: fetch once, share across components, refetch on Refresh.

import { keepPreviousData, notifyManager, QueryClient, useQuery } from "@tanstack/react-query";
import { hc, type ClientResponse } from "hono/client";

import type { BranchReport } from "@/lib/github/branches";
import { mapLimit } from "@/lib/github/http";
import type { Inbox } from "@/lib/github/inbox";
import type { Result } from "@/lib/github/result";
import type { Period } from "@/lib/recap";
import type { Reading, Score } from "@/lib/score";
import { newest, type Snapshot } from "@/lib/snapshot";
import type { SecurityAlert } from "@/lib/triage";
import { jobsKey, type WorkflowReport, type WorkflowRun } from "@/lib/workflows";
import type { ApiType } from "@/worker";

import { connected } from "./connection";
import { sameUser } from "./user";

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
    window.location.assign("/signin?reason=ended");
    return new Promise<never>(() => {});
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  if (!sameUser(res.headers.get("X-User"))) return new Promise<never>(() => {});
  return res.json() as Promise<T>;
}

export const useSession = () =>
  useQuery({ queryKey: ["session"], queryFn: async () => json(await api.session.$get()), staleTime: Infinity });

/** For what the live connection brings while it's up: asked for on a timer only while it isn't. */
const useOffline = (ms: number) => (connected.useValue() ? false : ms);

/** The deployed build, checked on focus. The live connection reports it too, every couple of minutes. */
export const useDeployedBuild = () =>
  useQuery({
    queryKey: ["version"],
    queryFn: async () => json(await api.version.$get()),
    refetchInterval: useOffline(5 * 60_000),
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

/** Pushed: stars as they happen, and followers when the Hub finds a new one. */
export const useActivity = () =>
  useQuery({ queryKey: ["activity"], queryFn: async () => json(await api.activity.$get()), refetchInterval: useOffline(5 * 60_000) });

/** Pushed when a branch or a PR's state changes. */
export const useBranches = () =>
  useQuery({
    queryKey: ["branches"],
    queryFn: () => loadSnapshot<BranchReport>("branches", async (query) => json(await api.branches.$get({ query }))),
    refetchInterval: (q) => (retrying(q.state.data) ? 60_000 : false),
  });

/** GitHub Actions runs. Pushed as they start and finish; without the live connection, asked for as often as the Hub reads them. */
export const useWorkflows = () => {
  const every = useOffline(2 * 60_000);
  return useQuery({
    queryKey: ["workflows"],
    queryFn: () => loadSnapshot<WorkflowReport>("workflows", async (query) => json(await api.workflows.$get({ query }))),
    refetchInterval: (q) => (retrying(q.state.data) ? 60_000 : every),
  });
};

/**
 * Which step each of these runs is on. GitHub announces no steps, so this is asked for on a timer even with the live
 * connection up, but only while something runs and a visible tab shows it. Asked at once when a run changes state.
 */
export const useWorkflowJobs = (runs: WorkflowRun[]) => {
  const running = runs.some((r) => r.state === "running");
  return useQuery({
    queryKey: ["workflow-jobs", ...runs.map(jobsKey)],
    queryFn: async () => json(await api.workflows.jobs.$get()),
    enabled: runs.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 8_000,
    refetchOnWindowFocus: true,
    refetchInterval: (q) => {
      if (retrying(q.state.data)) return 60_000;
      if (running) return 10_000;
      // GitHub didn't answer for one of them: nothing else would ask again.
      const read = q.state.data?.ok ? q.state.data.data.runs : undefined;
      return read && runs.some((run) => !read.some((r) => r.key === jobsKey(run))) ? 60_000 : false;
    },
  });
};

/** Pushed every couple of minutes. */
export const useRateLimits = () =>
  useQuery({
    queryKey: ["rate-limits"],
    queryFn: async () => json(await api["rate-limits"].$get()),
    refetchInterval: useOffline(60_000),
  });

/** What the overall score has been, and each change pushed as a tab records it. Kept by the Hub; GitHub isn't asked. */
export const useScores = () => useQuery({ queryKey: ["score"], queryFn: async () => json(await api.score.$get()) });

export async function recordScore(score: Score): Promise<void> {
  const log: Result<Reading[]> = await json(await api.score.$post({ json: score }));
  if (log.ok) queryClient.setQueryData(["score"], log);
}

/** A change another tab recorded, or this one: then it's here already. */
export function addReading(reading: Reading): void {
  queryClient.setQueryData<Result<Reading[]>>(["score"], (log) =>
    log?.ok && (log.data.at(-1)?.at ?? 0) < reading.at ? { ok: true, data: [...log.data, reading] } : log,
  );
}

/** A finished scan is pushed. While the first one runs, asking also restarts one that failed. */
export const useSecurity = () => {
  const every = connected.useValue() ? 30_000 : 5_000;
  return useQuery({
    queryKey: ["security"],
    queryFn: async () => json(await api.security.$get()),
    refetchInterval: (q) => (q.state.data && !q.state.data.ok && q.state.data.error.kind === "scanning" ? every : false),
  });
};

/**
 * Refresh: the Hub refetches the inbox, stars, stale branches and workflow runs from GitHub and returns them. The security scan isn't
 * redone (it's expensive and runs on its own schedule), but the stored one is reread: it may
 * have finished, or dropped a deleted repo, since this tab loaded it.
 */
export async function refreshAll(): Promise<void> {
  const [inbox, activity, branches, workflows] = await Promise.all([
    api.refresh.$post().then(json),
    api.activity.$post().then(json),
    api.branches.$post().then(json),
    api.workflows.$post().then(json),
    queryClient.invalidateQueries({ queryKey: ["security"] }),
  ]);
  notifyManager.batch(() => {
    queryClient.setQueryData(["inbox"], newest(current<Inbox>("inbox"), inbox));
    queryClient.setQueryData(["activity"], activity);
    queryClient.setQueryData(["branches"], newest(current<BranchReport>("branches"), branches));
    queryClient.setQueryData(["workflows"], newest(current<WorkflowReport>("workflows"), workflows));
  });
  void queryClient.invalidateQueries({ queryKey: ["rate-limits"] });
}

/**
 * Catch up after missing live updates. Unlike Refresh it takes what the Hub has if that's current,
 * so several tabs, or a page still loading, cost GitHub one read. The first round joins a load
 * already under way; if something changed after that one started, the second gets it.
 */
export async function catchUp(): Promise<void> {
  const keys = ["inbox", "activity", "branches", "security", "score", "claude", "workflows", "recap"];
  for (let round = 0; round < 2; round++) {
    await Promise.all(keys.map((key) => queryClient.refetchQueries({ queryKey: [key], type: "active" }, { cancelRefetch: false })));
  }
}

// ---------- What changed ----------

/** Pushed as it gets further. Null until you've asked for this period. */
export const useRecap = (days: Period) => {
  const every = useOffline(5_000);
  return useQuery({
    queryKey: ["recap", days],
    queryFn: async () => json(await api.recap.$get({ query: { days: String(days) } })),
    refetchInterval: (q) => (q.state.data?.ok && q.state.data.data.recap && q.state.data.data.recap.state !== "done" ? every : false),
  });
};

export async function startRecap(days: Period) {
  const started = await json(await api.recap.$post({ query: { days: String(days) } }));
  await queryClient.invalidateQueries({ queryKey: ["recap"] });
  return started;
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

/** GitHub is asked about each update several times, so only a few at once. */
const UPDATES_AT_ONCE = 4;

/** Whether each Dependabot update can be merged, read fresh every time you ask. By URL. */
export const useUpdateVerdicts = (prs: { url: string; repo: string; number: number }[]) =>
  useQuery({
    queryKey: ["updates", ...prs.map((p) => p.url)],
    queryFn: async () =>
      new Map(
        await mapLimit(prs, UPDATES_AT_ONCE, async ({ url, repo, number }) => {
          const read = api.update.$get({ query: { repo, number: String(number) } }).then(json);
          // One that can't be read doesn't stop the others.
          const verdict = await read.catch((err: unknown) => ({
            ok: false as const,
            error: { message: err instanceof Error ? err.message : String(err) },
          }));
          return [url, verdict] as const;
        }),
      ),
    staleTime: Infinity,
    gcTime: 0,
  });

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

/** Runs you started. Pushed as they move; without the live connection, asking makes the Hub check GitHub. */
export const useClaudeRuns = () => {
  const every = useOffline(30_000);
  return useQuery({
    queryKey: ["claude"],
    queryFn: async () => json(await api.claude.$get()),
    refetchInterval: (q) => {
      const runs = q.state.data?.ok ? Object.values(q.state.data.data) : [];
      return runs.some((r) => r.state === "requested" || r.state === "working") ? every : false;
    },
  });
};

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
