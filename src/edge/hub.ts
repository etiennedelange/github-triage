import { DurableObject } from "cloudflare:workers";

import type { ActionEffect, ActionRequest } from "@/lib/actions";
import { advanceRun, claudeKey, isActiveRun, pruneRuns, TRIGGER, type ClaudeRun, type ClaudeRuns, type ClaudeSignal } from "@/lib/claude";
import { fetchAssignees, performAction } from "@/lib/github/actions";
import { fetchAlertDetail, fetchIssueDetail, fetchPrDetail, type AlertDetail, type IssueDetail, type PrDetail } from "@/lib/github/detail";
import { fetchRunProgress, hasClaudeWorkflow, postIssueComment } from "@/lib/github/claude";
import { GitHubError, mapLimit, RateLimitError, rest, write, type GitHubAuth } from "@/lib/github/http";
import { diffSeen, fetchSnapshot, logStar, toActivity, watcherKey, type Activity, type Seen, type StarLog } from "@/lib/github/activity";
import { changedRepos, fetchBranches, refetchBranches, type BranchReport } from "@/lib/github/branches";
import { fetchDefaultBranches, fetchInbox, fetchRateLimits, fetchViewerLogin, type Inbox, type RateLimits } from "@/lib/github/inbox";
import { asResult, MissingTokenError, ScanPendingError, toFailure, type Result } from "@/lib/github/result";
import { listInstalledRepos, listOwnedRepos, scanOne, SCANNERS, type SecurityReport } from "@/lib/github/security";
import { fetchRepoRecap, fileUrl } from "@/lib/github/recap";
import { fetchUpdate } from "@/lib/github/updates";
import { fetchJobs, fetchRuns, toReport } from "@/lib/github/workflows";
import { applyAlerts, type AlertChange } from "@/lib/live";
import {
  briefFor,
  flagsOfReview,
  PERIODS,
  RECAP_AT_ONCE,
  sortFlags,
  type ClaudeSetup,
  type Flag,
  type Making,
  type Period,
  type Recap,
  type RepoRecap,
  type Review,
} from "@/lib/recap";
import { logScore, type Counts, type Reading, type Score, type ScoreLog } from "@/lib/score";
import { isFresh, lastGood, type Snapshot } from "@/lib/snapshot";
import { sectionsFor, type AlertSource, type Issue, type PullRequest, type ScannerStatus, type SectionContext } from "@/lib/triage";
import type { UpdateVerdict } from "@/lib/updates";
import { hasCurrentJobs, mergeRuns, runsWithJobs, type WorkflowJobsReport, type WorkflowReport } from "@/lib/workflows";
import type { MockWrite } from "@/mock/github";

import { ACCESS_MS, fetchAccess, mayHear, movesAccess, type Access } from "./access";
import { hubByLogin, hubName, isMocked, splitList, type EdgeEnv } from "./env";
import { changesFor, subjectKey, type Change, type SubjectKey } from "./events";
import { claudeNotice, noticesFor } from "./notices";
import { clientHello, type ServerMessage } from "./protocol";
import { generateVapidKeys, sendPush, type PushMessage, type PushSubscriptionJSON, type VapidKeys } from "./push";
import { fetchAlert, fetchOpenPrs, fetchRecentlyUpdated, fetchSubjects, fetchTeams, subjectUrls } from "./refetch";
import { claudeReviewer, claudeSetup, whyNotStarted, type Reviewer } from "./reviewer";
import { TokenKeeper, type StoredTokens } from "./tokens";

/** Coalesce bursts (a check-suite storm, a PR opened with labels and reviewers) into one fetch. */
const DEBOUNCE_MS = 1_500;
/** Stale branches can wait a little longer, so a burst of pushes is one reread. */
const BRANCHES_DEBOUNCE_MS = 5_000;
/** Mergeability is computed lazily after a push; look again once GitHub has worked it out. */
const MERGEABLE_RECHECK_MS = 30_000;
/** Rerun checks take a moment to show as running. */
const RERUN_RECHECK_MS = 5_000;
/** Catch-up search for repos without the App, only while a tab is open. */
const POLL_MS = 120_000;
/** Search indexing lags; overlap windows so nothing slips between polls. Duplicates are harmless. */
const POLL_OVERLAP_MS = 5 * 60_000;
const TEAMS_TTL_MS = 24 * 3_600_000;
/** The stored inbox is served for this long; Refresh and webhook events end it early. */
const INBOX_MAX_AGE_MS = 60_000;
/** Longest wait for another request's answer; GitHub drops a query at about ten seconds. */
const OTHERS_ANSWER_MS = 12_000;
const DELIVERIES_KEPT = 200;
/** Stars arrive by webhook; follows don't, so this is how late a new follower can show up. */
const ACTIVITY_MAX_AGE_MS = 5 * 60_000;
/** Push and PR-closed webhooks end it early; without webhooks (local mode) this is the lag. */
const BRANCHES_MAX_AGE_MS = 15 * 60_000;
/** While a tab is open the lists are reread this often, for what no webhook told us (and local mode has none). */
const INBOX_REREAD_MS = 15 * 60_000;
/** Until then only repos pushed to are reread. A branch going idle, or a PR closing without a webhook, shows no push. */
const BRANCHES_READ_ALL_MS = 60 * 60_000;

/** Workflow runs come by webhook; this is only for a delivery that got lost. */
const WORKFLOWS_MAX_AGE_MS = 15 * 60_000;
/** Without webhooks, at every poll: a little under POLL_MS, so none is missed by a moment. */
const WORKFLOWS_LOCAL_MAX_AGE_MS = 90_000;
/** One request each, so only the repos pushed to last. Webhooks cover the others. */
const WORKFLOW_REPOS = 15;

/** How often an active Claude run is checked on GitHub when its runs are read. */
const CLAUDE_CHECK_MS = 20_000;
/** How often one Claude hasn't finished is checked while a tab is open. */
const CLAUDE_POLL_MS = 30_000;
/** A security scan is redone once the last one is this old. */
const SECURITY_SCAN_INTERVAL_MS = 15 * 60_000;
/** The same while a tab stays open and webhooks bring new alerts: only for a delivery that got lost. */
const SECURITY_RESCAN_MS = 60 * 60_000;
/** Repo/scanner calls done per alarm tick: bounded well under any Workers subrequest cap. */
const SECURITY_SCAN_CHUNK = 15;
const SECURITY_SCAN_TICK_MS = 2_000;

/** Between two runs of reading repos for "What changed". */
const RECAP_TICK_MS = 500;
/** How long one run goes on: an alarm may take 15 minutes. */
const RECAP_RUN_MS = 5 * 60_000;
/** The made-up GitHub answers at once, so without a wait there would be nothing to see. As uneven as the real one. */
const mockReadMs = (i: number) => 900 + ((i * 7) % 10) * 220;
/** How often Claude's sessions are asked whether they're done, and when to stop asking. */
const REVIEW_TICK_MS = 10_000;
const REVIEW_MAX_MS = 20 * 60_000;
/** Each review costs money, so a period reviews at most the repos pushed to last. */
const REVIEWS_MAX = 15;

/** A browser that asked for notifications, by endpoint. `subject`: the app's contact URL for VAPID. */
type PushSubs = Record<string, { sub: PushSubscriptionJSON; subject: string; at: number }>;

/** Changes made to the fake GitHub; `since` is when the first was made. */
type MockLog = { since: number; writes: MockWrite[] };
const MOCK_RESET_MS = 3_600_000;
/** On the fake GitHub, other people do something this long after you open the app, and then this far apart. */
const MOCK_FIRST_MS = 8_000;
const MOCK_NEXT_MS = 4_000;

/** Changes after which the stored inbox is out of date. */
const DATES_INBOX = new Set<Change["kind"]>(["subject", "repo-prs", "repo-checks", "default-branch", "repos", "resync"]);

type ReadOptions = { force?: boolean; stored?: boolean };

/** Checkpoint for a scan in progress: resumed one bounded chunk at a time across alarm ticks. */
type SecurityJob = {
  repos: string[];
  sources: AlertSource[];
  index: number;
  alerts: SecurityReport["alerts"];
  repoScanners: Record<string, Record<AlertSource, { status: ScannerStatus; message?: string }>>;
  truncated: string[];
};

/** "What changed" being made. `heads`: the commit each review is about. The files it may link to are kept beside it, per repo. */
type RecapJob = {
  id?: string;
  days: Period;
  repos: string[];
  /** Read so far, in the order they finished, and being read now. */
  done?: string[];
  reading?: string[];
  heads: Record<string, string>;
  reviews: number;
};
const recapKey = (days: Period) => `recap:${days}`;
const recapPathsKey = (repo: string) => `recapPaths:${repo}`;

/** What a Hub takes over from the one that went by login: history, and the browsers that get notifications. Caches refill. */
const ADOPTED = [
  "starLog",
  "followers",
  "watchers",
  "claudeRuns",
  "securityReport",
  "scores",
  "scores:counts",
  "vapid",
  "pushSubs",
  ...PERIODS.map(recapKey),
];

/** What the tabs hold a copy of: reread here once, then they're told to fetch it from here. */
type Reread = "inbox" | "activity" | "branches" | "workflows";
/** When the tabs last heard of a reread; from when the first one connected. */
type Told = Partial<Record<Reread, number>>;
/** Queue keys: a subject ("o/r#12"), every open PR in a repo ("prs:o/r", rechecked once as "prs2:o/r"), its default branch ("main:o/r"). */
type ItemKey = SubjectKey | `prs:${string}` | `prs2:${string}` | `main:${string}`;
type QueueKey = ItemKey | Reread | "claude" | "mock";
const isItemKey = (k: QueueKey): k is ItemKey => k.includes("/");

type Distribute<T> = T extends unknown ? Omit<T, "seq"> : never;
type Outgoing = Distribute<ServerMessage>;

/**
 * One per GitHub user, by their ID (`hubFor`), and nothing in it is ever shared with another. Owns the OAuth tokens, the browsers' WebSockets
 * (hibernatable, so idle tabs cost nothing) and the change pipeline:
 * webhook/poll → debounced queue → one batched GraphQL read → per-item deltas.
 * With no tab connected it only notes that something changed.
 */
export class Hub extends DurableObject<EdgeEnv> {
  private readonly tokens: TokenKeeper;
  /** Broadcast counter, mirrored to storage so it survives hibernation without gaps. */
  private seq = 0;
  /** Which snapshots a request is fetching right now. Only markers: never await another request's work. */
  private readonly asking = new Map<string, symbol>();
  /** The fake GitHub (see MOCK_GITHUB). */
  private mock?: { fetch: typeof fetch; log: MockLog };

  constructor(ctx: DurableObjectState, env: EdgeEnv) {
    super(ctx, env);
    const storage = ctx.storage;
    void ctx.blockConcurrencyWhile(async () => {
      this.seq = (await storage.get<number>("seq")) ?? 0;
    });
    this.tokens = new TokenKeeper(
      {
        get: () => storage.get<StoredTokens>("tokens"),
        put: (t) => storage.put("tokens", t),
        delete: async () => void (await storage.delete("tokens")),
      },
      { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET },
    );
  }

  // ---------- RPC: tokens (the Worker's OAuth handlers store them; only the Hub reads them) ----------

  async saveTokens(tokens: StoredTokens): Promise<void> {
    // The Worker picks the Hub by the same ID, so this can't happen. If it ever did, it would hand someone another's data.
    if (this.ctx.id.name !== hubName(String(tokens.id))) throw new Error("These tokens belong to another user's Hub.");
    await this.ctx.storage.put("tokens", tokens);
    await this.ctx.storage.delete(["teams", "graphqlPausedUntil", "access"]);
    await this.adoptByLogin(tokens);
  }

  async signOut(): Promise<void> {
    // Browsers resubscribe on their next signed-in load (see src/client/push.ts).
    await this.ctx.storage.delete([
      "tokens",
      "teams",
      "access",
      "securityReport",
      "securityJob",
      "alertsDuringScan",
      "inbox",
      "activity",
      "branches",
      "branchesChanged",
      "workflows",
      "workflowJobs",
      "graphqlPausedUntil",
      "pushSubs",
      ...(await this.ctx.storage.list({ prefix: "recap" })).keys(),
    ]);
    for (const ws of this.ctx.getWebSockets()) ws.close(4001, "Signed out");
  }

  // ---------- Migration from Hubs that went by login (remove once every deployment has run it) ----------

  /** On sign-in: takes over your history from the Hub that had your login, if that one can show it's yours. */
  private async adoptByLogin({ id, login }: StoredTokens): Promise<void> {
    if (await this.ctx.storage.get("adopted")) return;
    try {
      const entries = (await hubByLogin(this.env, login).handOver(id)) as Record<string, unknown> | null;
      if (entries) await this.ctx.storage.put({ ...entries, adopted: true });
    } catch (err) {
      // Not marked adopted, so the next sign-in tries again.
      console.error("hub: couldn't take over what was kept by login", err);
    }
  }

  /**
   * On a Hub that went by login: its history if its own token is `id`'s, and then it forgets everything. A matching login
   * proves nothing, as someone else may have had it before. Null if it can't tell, or has nothing.
   */
  async handOver(id: number): Promise<Record<string, unknown> | null> {
    const storage = this.ctx.storage;
    if (!(await storage.get("tokens"))) return null;
    const owner = await this.withAuth((auth) => rest<{ id: number }>(auth, "/user"));
    if (owner.id !== id) return null;
    const kept = Object.fromEntries(await storage.get(ADOPTED));
    await storage.deleteAlarm();
    await storage.deleteAll();
    for (const ws of this.ctx.getWebSockets()) ws.close(4000, "Moved");
    return kept;
  }

  // ---------- RPC: webhooks ----------

  async webhook(delivery: string, event: string, payload: unknown): Promise<void> {
    // First, before anything of it is kept, logged or sent on.
    if (!(await this.mayHear(event, payload))) return;
    const seen = (await this.ctx.storage.get<string[]>("deliveries")) ?? [];
    if (delivery && seen.includes(delivery)) return;
    await this.ctx.storage.put("deliveries", [...seen.slice(-(DELIVERIES_KEPT - 1)), delivery]);

    const changes = await this.confirmAlerts(changesFor(event, payload));
    if (!changes.length) return;
    const at = Date.now();
    // A tab that connects later compares this with what it shows.
    await this.ctx.storage.put("lastEventAt", at);
    // Marks the stored inbox out of date (isFresh). It's kept, for when GitHub can't answer.
    if (changes.some((c) => DATES_INBOX.has(c.kind))) await this.ctx.storage.put("inboxChangedAt", at);
    if (changes.some((c) => c.kind === "resync")) {
      // Other repos may be visible now, so what's stored about them all is out of date too.
      await this.ctx.storage.delete("activity");
      const report = await this.ctx.storage.get<BranchReport>("branches");
      if (report) await this.ctx.storage.put("branches", { ...report, readAt: undefined, listedAt: undefined } satisfies BranchReport);
    }
    const stars = changes.flatMap((c) => (c.kind === "star" ? [c] : []));
    const activity = stars.length > 0;
    if (activity) {
      let log = await this.starLog();
      for (const c of stars) log = logStar(log, c.star, c.starred);
      await this.ctx.storage.put("starLog", log);
      await this.ctx.storage.delete("activity");
    }
    const pushed = changes.flatMap((c) => (c.kind === "branches" ? [c.repo.toLowerCase()] : []));
    // Out of date, but kept to show while the repo is reread.
    if (pushed.length) {
      const changed = (await this.ctx.storage.get<Record<string, number>>("branchesChanged")) ?? {};
      for (const repo of pushed) changed[repo] = at;
      await this.ctx.storage.put("branchesChanged", changed);
    }
    // Claude runs advance with nobody watching too, like the star log.
    const signals = changes.flatMap((c) => (c.kind === "claude" ? [c.signal] : []));
    const advanced = signals.length ? await this.advanceClaude(signals) : [];
    const claude = advanced.length > 0;
    // Runs too: the next tab to open shows what is under way.
    const workflows = await this.keepRuns(changes.flatMap((c) => (c.kind === "workflow" ? [c.run] : [])));
    // Notifications go out whether or not a tab is open: they're for when none is.
    await this.notify(event, payload, changes, advanced);
    // Before the no-tab return: the stored scan must forget the repo even with nobody watching.
    const goneRepos = changes.flatMap((c) => (c.kind === "repo-gone" ? [c.repo] : []));
    const goneAlerts = goneRepos.length ? await this.forgetRepos(goneRepos) : [];
    // Kept with nobody watching too: the next tab reads the stored scan, not this event.
    const alertChanges = changes.flatMap((c): AlertChange[] =>
      c.kind === "alert" ? [{ url: c.alert.url, alert: c.alert }] : c.kind === "alert-gone" ? [{ url: c.url, alert: null }] : [],
    );
    // An alert you were never shown goes without a word.
    const known = new Set((await this.ctx.storage.get<SecurityReport>("securityReport"))?.alerts.map((a) => a.url));
    if (alertChanges.length) await this.keepAlerts(alertChanges);
    // Nobody watching: a tab that opens later sees lastEventAt and resyncs once.
    if (!this.ctx.getWebSockets().length) return;

    for (const url of goneAlerts) this.broadcast({ type: "alert-gone", at, url });
    if (claude) this.broadcast({ type: "claude", at });
    if (workflows) this.broadcast({ type: "workflows", at });
    const keys: QueueKey[] = [];
    for (const c of changes) {
      if (c.kind === "subject") keys.push(c.key);
      else if (c.kind === "repo-prs") keys.push(`prs:${c.repo}`);
      else if (c.kind === "repo-checks") keys.push(`prs2:${c.repo}`);
      else if (c.kind === "default-branch") keys.push(`main:${c.repo}`);
      else if (c.kind === "repos") keys.push("inbox");
      else if (c.kind === "star") keys.push("activity");
      else if (c.kind === "alert") this.broadcast({ type: "alert", at, alert: c.alert });
      else if (c.kind === "alert-gone") {
        if (known.has(c.url)) this.broadcast({ type: "alert-gone", at, url: c.url });
      } else if (c.kind === "resync") this.broadcast({ type: "resync", build: __BUILD_ID__ });
    }
    if (keys.length) await this.enqueue(keys, DEBOUNCE_MS);
    // Reread here first, then the tabs are told: each tab asking GitHub itself spent the hourly budget.
    if (pushed.length) await this.enqueue(["branches"], BRANCHES_DEBOUNCE_MS);
  }

  /** Whether this Hub's user can read what a webhook is about, by GitHub's answer to their own token. */
  private async mayHear(event: string, payload: unknown): Promise<boolean> {
    // Signed out: nobody to ask as, and nobody to tell.
    if (!(await this.ctx.storage.get("tokens"))) return false;
    const before = await this.ctx.storage.get<Access>("access");
    const force = movesAccess(event);
    const answer = await this.snapshot(
      "access",
      { force },
      async (cached: Access) => isFresh(cached, ACCESS_MS),
      () => this.withAuth(fetchAccess),
    );
    if (answer.ok && !answer.data.stale) return mayHear(event, payload, answer.data, before);
    // GitHub didn't say, so this one is dropped unseen. The next load asks GitHub for the lists again, and gets what was missed.
    console.error("hub: couldn't check access for a webhook");
    const at = Date.now();
    await this.ctx.storage.put({ lastEventAt: at, inboxChangedAt: at });
    return false;
  }

  /**
   * Who can read a repo can't always read its alerts, so none is taken from a webhook: each is read with your own token,
   * and one GitHub won't show you is dropped.
   */
  private async confirmAlerts(changes: Change[]): Promise<Change[]> {
    const confirmed = await mapLimit(changes, 3, async (c): Promise<Change[]> => {
      if (c.kind !== "alert" && c.kind !== "alert-refetch") return [c];
      const { repo, source, number } = c.kind === "alert" ? c.alert : c;
      const alert = await this.withAuth((auth) => fetchAlert(auth, repo, source, number)).catch((err) => {
        console.error("hub: couldn't read an alert", toFailure(err).status ?? "");
        return null;
      });
      return alert ? [{ kind: "alert", alert }] : [];
    });
    return confirmed.flat();
  }

  // ---------- RPC: dashboard data (the Hub is the app's only cache) ----------

  /**
   * From storage while it's current; `force` (Refresh) refetches. `stored`: don't wait for GitHub
   * if there's anything to show; an old snapshot comes back marked `outdated`. When GitHub fails,
   * the last good one comes back marked `stale` rather than nothing.
   * A caller that finds another already asking waits for that answer to be stored, by its own timer:
   * sharing the in-flight promise across requests is exactly what hangs on Workers.
   */
  private snapshot<T extends Snapshot>(
    key: string,
    { force = false, stored = false }: ReadOptions,
    isCurrent: (cached: T) => Promise<boolean>,
    fetchNew: (cached: T | undefined) => Promise<T>,
  ): Promise<Result<T>> {
    return asResult(async () => {
      const cached = await this.ctx.storage.get<T>(key);
      if (!force && cached && (await isCurrent(cached))) return cached;
      if (stored && cached) return { ...cached, outdated: true };
      if (!force && (await this.othersAnswer(key))) {
        const theirs = await this.ctx.storage.get<T>(key);
        if (theirs && (await isCurrent(theirs))) return theirs;
      }
      const asking = Symbol(key);
      this.asking.set(key, asking);
      try {
        const fetched = await fetchNew(cached);
        // A slow answer mustn't replace one GitHub was asked for later.
        const latest = await this.ctx.storage.get<T>(key);
        if (latest && Date.parse(latest.fetchedAt) > Date.parse(fetched.fetchedAt)) return latest;
        await this.ctx.storage.put(key, fetched);
        return fetched;
      } catch (err) {
        console.error(`hub: ${key} failed`, err);
        return lastGood(cached, err);
      } finally {
        if (this.asking.get(key) === asking) this.asking.delete(key);
      }
    });
  }

  /** True once another request that was fetching `key` is done; false if none was, or it takes too long. */
  private async othersAnswer(key: string): Promise<boolean> {
    const asking = this.asking.get(key);
    if (!asking) return false;
    for (const until = Date.now() + OTHERS_ANSWER_MS; Date.now() < until;) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (this.asking.get(key) !== asking) return true;
    }
    return false;
  }

  private async owners(): Promise<string[]> {
    return [await this.viewerLogin(), ...splitList(this.env.TRIAGE_OWNERS)];
  }

  /** PRs and issues, until a webhook about one. */
  getInbox(options: ReadOptions = {}): Promise<Result<Inbox>> {
    return this.snapshot(
      "inbox",
      options,
      async (cached: Inbox) => isFresh(cached, INBOX_MAX_AGE_MS, await this.ctx.storage.get<number>("inboxChangedAt")),
      async () => {
        const owners = await this.owners();
        return this.withAuth((auth) => fetchInbox(auth, owners));
      },
    );
  }

  /** Stars, follows and watches, from storage for five minutes; `force` (Refresh) refetches. */
  getActivity(force = false): Promise<Result<Activity>> {
    return asResult(async () => {
      const cached = await this.ctx.storage.get<Activity>("activity");
      if (!force && cached && Date.now() - Date.parse(cached.fetchedAt) < ACTIVITY_MAX_AGE_MS) return cached;
      const before = cached?.events;
      const fetchedAt = new Date().toISOString();
      const snap = await this.withAuth(fetchSnapshot);
      // A refused or cut-short list reads as "nobody": keep what we'd seen, or all would come back as new.
      const prev = await this.ctx.storage.get<{ seen: Seen }>("followers");
      const prevWatchers = await this.ctx.storage.get<{ seen: Seen }>("watchers");
      const followers =
        !snap.complete.followers && prev
          ? prev
          : {
              seen: diffSeen(
                prev?.seen,
                snap.followers.map((f) => f.login),
                fetchedAt,
              ),
            };
      const watchers =
        !snap.complete.watchers && prevWatchers
          ? prevWatchers
          : { seen: diffSeen(prevWatchers?.seen, snap.watchers.map(watcherKey), fetchedAt) };
      const activity = toActivity(snap, { followers: followers.seen, watchers: watchers.seen }, await this.starLog(), fetchedAt);
      await this.ctx.storage.put({ followers, watchers, activity });
      // Whoever's asking, the other tabs are told what it found.
      if (JSON.stringify(activity.events) !== JSON.stringify(before)) this.broadcast({ type: "activity", at: Date.now() });
      return activity;
    });
  }

  /** Stale branches. A push rereads only its repo; every 15 minutes, or on Refresh, any repo with pushes we weren't told of. */
  getBranches(options: ReadOptions = {}): Promise<Result<BranchReport>> {
    const changed = async (report: BranchReport) =>
      changedRepos(report, (await this.ctx.storage.get<Record<string, number>>("branchesChanged")) ?? {});
    const within = (at: string | undefined, ms: number) => !!at && Date.now() - Date.parse(at) < ms;
    return this.snapshot(
      "branches",
      options,
      async (cached: BranchReport) => within(cached.listedAt, BRANCHES_MAX_AGE_MS) && !(await changed(cached)).length,
      async (cached) => {
        const repos = cached ? await changed(cached) : [];
        if (!options.force && cached && within(cached.listedAt, BRANCHES_MAX_AGE_MS)) {
          return this.withAuth((auth) => refetchBranches(auth, cached, repos));
        }
        const owners = await this.owners();
        const previous = within(cached?.readAt, BRANCHES_READ_ALL_MS) ? cached : undefined;
        return this.withAuth((auth) => fetchBranches(auth, owners, Number(this.env.TRIAGE_MAX_REPOS) || 50, previous, repos));
      },
    );
  }

  private get workflowsMaxAge(): number {
    return this.localMode ? WORKFLOWS_LOCAL_MAX_AGE_MS : WORKFLOWS_MAX_AGE_MS;
  }

  /** What GitHub Actions is running, and what just finished. */
  getWorkflows(options: ReadOptions = {}): Promise<Result<WorkflowReport>> {
    return this.snapshot(
      "workflows",
      options,
      async (cached: WorkflowReport) => Date.now() - Date.parse(cached.fetchedAt) < this.workflowsMaxAge,
      async (cached) => {
        const fetchedAt = new Date().toISOString();
        const owners = await this.owners();
        const read = await this.withAuth(async (auth) =>
          fetchRuns(
            auth,
            await (this.localMode ? listOwnedRepos(auth, owners, WORKFLOW_REPOS) : listInstalledRepos(auth, WORKFLOW_REPOS)),
            cached?.runs ?? [],
          ),
        );
        // Webhooks may have moved some on while GitHub was answering.
        const latest = await this.ctx.storage.get<WorkflowReport>("workflows");
        return toReport(latest?.runs ?? [], read, fetchedAt);
      },
    );
  }

  /** The jobs and steps of the runs under way or failed. Read only while a tab shows them, and once for all tabs. */
  async getWorkflowJobs(): Promise<Result<WorkflowJobsReport>> {
    const wanted = async () => runsWithJobs((await this.ctx.storage.get<WorkflowReport>("workflows"))?.runs ?? []);
    return this.snapshot(
      "workflowJobs",
      {},
      async (cached: WorkflowJobsReport) => hasCurrentJobs(cached, await wanted()),
      async (cached) => {
        const fetchedAt = new Date().toISOString();
        const runs = await wanted();
        return { runs: await this.withAuth((auth) => fetchJobs(auth, runs, cached?.runs ?? [])), fetchedAt };
      },
    );
  }

  /** Stores what a webhook said of a run; true if that was news. Before the first read there is no report, so its date says "never". */
  private async keepRuns(runs: WorkflowReport["runs"]): Promise<boolean> {
    if (!runs.length) return false;
    const report = (await this.ctx.storage.get<WorkflowReport>("workflows")) ?? {
      runs: [],
      unchecked: [],
      fetchedAt: new Date(0).toISOString(),
    };
    const merged = mergeRuns(report.runs, runs);
    if (merged === report.runs) return false;
    await this.ctx.storage.put("workflows", { ...report, runs: merged } satisfies WorkflowReport);
    return true;
  }

  /** Started on first use, so "stars since" has a date even before the first star arrives. */
  private async starLog(): Promise<StarLog> {
    const log = await this.ctx.storage.get<StarLog>("starLog");
    if (log) return log;
    const fresh: StarLog = { since: new Date().toISOString(), stars: [] };
    await this.ctx.storage.put("starLog", fresh);
    return fresh;
  }

  // ---------- RPC: the overall score's history (storage only, never GitHub) ----------

  getScores(): Promise<Result<Reading[]>> {
    return asResult(async () => (await this.scores()).readings);
  }

  recordScore(score: Score): Promise<Result<Reading[]>> {
    return asResult(async () => {
      const log = await this.scores();
      const next = logScore(log, score, Date.now());
      if (next !== log) await this.ctx.storage.put({ scores: next.readings, "scores:counts": next.counts });
      const reading = next.readings.at(-1);
      if (reading && next.readings !== log.readings) this.broadcast({ type: "score", at: reading.at, reading });
      return next.readings;
    });
  }

  private async scores(): Promise<ScoreLog> {
    const readings = await this.ctx.storage.get<Reading[]>("scores");
    if (readings) return { readings, counts: await this.ctx.storage.get<Counts>("scores:counts") };
    return { readings: isMocked(this.env) ? (await import("@/mock/fixtures")).scores() : [] };
  }

  // ---------- RPC: one item, for the inspector (uncached: the browser keeps it) ----------

  getPrDetail(repo: string, number: number): Promise<Result<PrDetail>> {
    return asResult(() => this.withAuth((auth) => fetchPrDetail(auth, repo, number)));
  }

  /** Whether a Dependabot pull request can be merged as it is. */
  getUpdate(repo: string, number: number): Promise<Result<UpdateVerdict>> {
    return asResult(async () => {
      const viewer = await this.viewerLogin();
      return this.withAuth((auth) => fetchUpdate(auth, viewer, repo, number));
    });
  }

  getIssueDetail(repo: string, number: number): Promise<Result<IssueDetail>> {
    return asResult(() => this.withAuth((auth) => fetchIssueDetail(auth, repo, number)));
  }

  getAlertDetail(repo: string, source: AlertSource, number: number): Promise<Result<AlertDetail>> {
    return asResult(() => this.withAuth((auth) => fetchAlertDetail(auth, repo, source, number)));
  }

  getAssignees(repo: string): Promise<Result<string[]>> {
    return asResult(() => this.withAuth((auth) => fetchAssignees(auth, repo)));
  }

  // ---------- RPC: writes ----------

  /**
   * Does what you asked on GitHub, then tells every tab what changed. The item is reread directly
   * rather than by refetching the inbox: GitHub's search takes a while to notice a change.
   */
  act(action: ActionRequest): Promise<Result<ActionEffect>> {
    return asResult(async () => {
      const viewer = await this.viewerLogin();
      await this.withAuth((auth) => performAction(auth, viewer, action));
      const at = Date.now();

      if (action.type === "delete-branch" || action.type === "archive-branch") {
        const report = await this.ctx.storage.get<BranchReport>("branches");
        if (report) {
          const branches = report.branches.filter((b) => b.repo !== action.repo || b.name !== action.branch);
          await this.ctx.storage.put("branches", { ...report, branches } satisfies BranchReport);
        }
        this.broadcast({ type: "branches", at });
        return { at, branches: true };
      }
      if (action.type === "dismiss-alert") {
        const alertGone = action.url;
        await this.keepAlerts([{ url: alertGone, alert: null }]);
        this.broadcast({ type: "alert-gone", at, url: alertGone });
        return { at, alertGone };
      }
      if (!("number" in action)) return { at };

      // The stored inbox is now out of date for the next page load.
      await this.ctx.storage.put({ lastEventAt: at, inboxChangedAt: at });
      const key = subjectKey(action.repo, action.number);
      if (action.type === "rerun") await this.enqueue([key], RERUN_RECHECK_MS);
      // It worked, so failing to reread it isn't a failure: a webhook, the poll or Refresh catches up.
      const reread = async () => {
        const [items, ctx] = await Promise.all([this.withAuth((auth) => fetchSubjects(auth, [key])), this.sectionContext()]);
        const item = items.get(key);
        if (!item) return undefined;
        const sections = sectionsFor(item, ctx);
        this.broadcast({ type: "item", at, item, sections });
        return { url: item.url, item, sections };
      };
      return { at, item: await reread().catch(() => undefined) };
    });
  }

  // ---------- RPC: Fix with Claude ----------

  /**
   * Runs you started. Active ones are also checked on GitHub (at most every 20s each), so they
   * advance without webhooks: local mode gets none, and a delivery can be missed.
   */
  getClaudeRuns(): Promise<Result<ClaudeRuns>> {
    return asResult(async () => {
      const stored = pruneRuns((await this.ctx.storage.get<ClaudeRuns>("claudeRuns")) ?? {});
      const now = Date.now();
      const due = Object.values(stored).filter(
        (r) => isActiveRun(r, now) && now - Date.parse(r.checkedAt ?? r.requestedAt) >= CLAUDE_CHECK_MS,
      );
      if (!due.length) return stored;
      // A failed check (rate limit, access lost) just leaves the run where it was until next time.
      const found = await mapLimit(due, 3, (run) => this.withAuth((auth) => fetchRunProgress(auth, run)).catch(() => []));
      const at = new Date(now).toISOString();
      // Re-read: a webhook may have advanced a run while we were asking GitHub.
      let runs = (await this.ctx.storage.get<ClaudeRuns>("claudeRuns")) ?? {};
      for (const run of due) {
        const key = claudeKey(run.repo, run.number);
        if (runs[key]) runs = { ...runs, [key]: { ...runs[key], checkedAt: at } };
      }
      const advanced = found.flat().reduce((acc, sig) => advanceRun(acc, sig, at), runs);
      await this.ctx.storage.put("claudeRuns", advanced);
      if (advanced !== runs) this.broadcast({ type: "claude", at: now });
      return pruneRuns(advanced, now);
    });
  }

  /** Whether the repo runs the Claude GitHub Action, so an @claude comment gets answered. Uncached. */
  claudeSetup(repo: string): Promise<Result<boolean>> {
    return asResult(() => this.withAuth((auth) => hasClaudeWorkflow(auth, repo)));
  }

  /** Posts your @claude comment on the issue and starts tracking the run. Asking again restarts it. */
  requestClaude(repo: string, number: number, body: string): Promise<Result<ClaudeRun>> {
    return asResult(async () => {
      if (!body.includes(TRIGGER)) throw new Error(`The comment needs "${TRIGGER}" in it, or the Action won't answer.`);
      const commentUrl = await this.withAuth((auth) => postIssueComment(auth, repo, number, body));
      const now = new Date().toISOString();
      const run: ClaudeRun = { repo, number, state: "requested", requestedAt: now, updatedAt: now, commentUrl };
      const runs = pruneRuns((await this.ctx.storage.get<ClaudeRuns>("claudeRuns")) ?? {});
      await this.ctx.storage.put("claudeRuns", { ...runs, [claudeKey(repo, number)]: run });
      this.broadcast({ type: "claude", at: Date.now() });
      await this.enqueue(["claude"], CLAUDE_POLL_MS);
      return run;
    });
  }

  /** Applies webhook progress to stored runs; returns the runs that moved to a new state. */
  private async advanceClaude(signals: ClaudeSignal[]): Promise<ClaudeRun[]> {
    const before = (await this.ctx.storage.get<ClaudeRuns>("claudeRuns")) ?? {};
    const now = new Date().toISOString();
    const after = signals.reduce((runs, sig) => advanceRun(runs, sig, now), before);
    if (after === before) return [];
    await this.ctx.storage.put("claudeRuns", after);
    return Object.entries(after).flatMap(([key, run]) => (before[key]?.state !== run.state ? [run] : []));
  }

  // ---------- RPC: desktop notifications (Web Push) ----------

  /** The public key browsers subscribe with. Made on first use and kept: a new one voids every subscription. */
  async pushKey(): Promise<string> {
    return (await this.vapidKeys()).publicKey;
  }

  private async vapidKeys(): Promise<VapidKeys> {
    let keys = await this.ctx.storage.get<VapidKeys>("vapid");
    if (!keys) {
      keys = await generateVapidKeys();
      await this.ctx.storage.put("vapid", keys);
    }
    return keys;
  }

  /** Remembers this browser; `test` sends a notification straight away so you can see it works. */
  subscribePush(sub: PushSubscriptionJSON, origin: string, test: boolean): Promise<Result<void>> {
    return asResult(async () => {
      const login = await this.viewerLogin();
      // VAPID wants an https: or mailto: contact; local development has neither.
      const subject = origin.startsWith("https:") ? origin : `mailto:${login}@users.noreply.github.com`;
      const subs = (await this.ctx.storage.get<PushSubs>("pushSubs")) ?? {};
      await this.ctx.storage.put("pushSubs", { ...subs, [sub.endpoint]: { sub, subject, at: Date.now() } });
      if (!test) return;
      const sent = await sendPush(
        await this.vapidKeys(),
        sub,
        {
          title: "Notifications are on",
          body: "New review requests, assignments, mentions, security alerts and Claude runs will show up here.",
          url: origin,
          tag: "test",
          always: true,
        },
        subject,
      );
      if (sent.ok) return;
      await this.unsubscribePush(sub.endpoint);
      throw new Error(`The push service refused the test notification (${sent.status}).`);
    });
  }

  async unsubscribePush(endpoint: string): Promise<void> {
    const subs = (await this.ctx.storage.get<PushSubs>("pushSubs")) ?? {};
    delete subs[endpoint];
    await this.ctx.storage.put("pushSubs", subs);
  }

  /** Notifications for one webhook, to every subscribed browser. Never throws: the webhook's other work matters more. */
  private async notify(event: string, payload: unknown, changes: ReturnType<typeof changesFor>, advanced: ClaudeRun[]): Promise<void> {
    const subs = (await this.ctx.storage.get<PushSubs>("pushSubs")) ?? {};
    if (!Object.keys(subs).length) return;
    try {
      const owners = [await this.viewerLogin(), ...splitList(this.env.TRIAGE_OWNERS)];
      // Teams as last fetched: a GitHub call here would be for the rare team review request.
      const teams = (await this.ctx.storage.get<{ list: string[] }>("teams"))?.list ?? [];
      const messages: PushMessage[] = [
        ...noticesFor(event, payload, changes, { viewer: owners[0], owners, teams }),
        ...advanced.flatMap((run) => claudeNotice(run) ?? []),
      ];
      if (!messages.length) return;
      const keys = await this.vapidKeys();
      const gone: string[] = [];
      await Promise.all(
        Object.values(subs).flatMap(({ sub, subject }) =>
          messages.map(async (m) => {
            const res = await sendPush(keys, sub, m, subject).catch((err) => (console.error("hub: push failed", err), undefined));
            if (res?.gone) gone.push(sub.endpoint);
            else if (res && !res.ok) console.error(`hub: push refused (${res.status})`);
          }),
        ),
      );
      if (gone.length) {
        const now = (await this.ctx.storage.get<PushSubs>("pushSubs")) ?? {};
        for (const endpoint of gone) delete now[endpoint];
        await this.ctx.storage.put("pushSubs", now);
      }
    } catch (err) {
      console.error("hub: notify failed", err);
    }
  }

  /**
   * Live, uncached: `/rate_limit` costs nothing against either budget. GitHub can refuse some queries and
   * answer others at the same moment, so if this says there's quota after all, the wait for the reset ends.
   */
  getRateLimits(): Promise<Result<RateLimits>> {
    return asResult(async () => {
      const limits = await this.withAuth(fetchRateLimits);
      if (limits.graphql.remaining >= limits.graphql.limit * 0.1) await this.ctx.storage.delete("graphqlPausedUntil");
      return limits;
    });
  }

  /** Latest completed scan, kicking off a new one in the background if there isn't a fresh enough one. */
  getSecurity(): Promise<Result<SecurityReport>> {
    return asResult(async () => {
      const report = await this.ctx.storage.get<SecurityReport>("securityReport");
      const job = await this.ctx.storage.get<SecurityJob>("securityJob");
      const stale = !report || Date.now() - Date.parse(report.scannedAt) > SECURITY_SCAN_INTERVAL_MS;
      if (stale && !job) await this.startSecurityScan();
      if (!report) throw new ScanPendingError();
      return report;
    });
  }

  /** Keeps the stored scan true between scans. One under way may have read that repo already, so it gets them at the end. */
  private async keepAlerts(changes: AlertChange[]): Promise<void> {
    const report = await this.ctx.storage.get<SecurityReport>("securityReport");
    if (report) {
      const alerts = applyAlerts(report.alerts, changes);
      await this.ctx.storage.put("securityReport", { ...report, alerts, changedAt: new Date().toISOString() } satisfies SecurityReport);
    }
    if (!(await this.ctx.storage.get<SecurityJob>("securityJob"))) return;
    const during = (await this.ctx.storage.get<AlertChange[]>("alertsDuringScan")) ?? [];
    await this.ctx.storage.put("alertsDuringScan", [...during, ...changes]);
  }

  private async startSecurityScan(): Promise<void> {
    const max = Number(this.env.TRIAGE_MAX_REPOS) || 50;
    const owners = [await this.viewerLogin(), ...splitList(this.env.TRIAGE_OWNERS)];
    const repos = await this.withAuth((auth) => (this.localMode ? listOwnedRepos(auth, owners, max) : listInstalledRepos(auth, max))).catch(
      () => [] as string[],
    );
    if (!repos.length) return;
    const job: SecurityJob = {
      repos,
      sources: Object.keys(SCANNERS) as AlertSource[],
      index: 0,
      alerts: [],
      repoScanners: {},
      truncated: [],
    };
    await this.ctx.storage.delete("alertsDuringScan");
    await this.ctx.storage.put("securityJob", job);
    await this.schedule();
  }

  /** One bounded batch of repo/scanner calls, resumed from `job.index` on the next tick if not done. */
  private async continueSecurityScan(job: SecurityJob): Promise<void> {
    const jobs = job.repos.flatMap((repo) => job.sources.map((source) => ({ repo, source })));
    const end = Math.min(job.index + SECURITY_SCAN_CHUNK, jobs.length);
    const slice = jobs.slice(job.index, end);
    const results = await mapLimit(slice, 5, ({ repo, source }) => this.withAuth((auth) => scanOne(auth, repo, source)));
    slice.forEach(({ repo, source }, i) => {
      const res = results[i];
      (job.repoScanners[repo] ??= {} as Record<AlertSource, { status: ScannerStatus; message?: string }>)[source] = {
        status: res.status,
        message: res.message,
      };
      job.alerts.push(...res.alerts);
      if (res.truncated) job.truncated.push(`${repo} (${source})`);
    });
    job.index = end;

    if (job.index < jobs.length) {
      await this.ctx.storage.put("securityJob", job);
      return;
    }
    const report: SecurityReport = {
      alerts: applyAlerts(job.alerts, (await this.ctx.storage.get<AlertChange[]>("alertsDuringScan")) ?? []),
      repos: job.repos.map((repo) => ({ repo, scanners: job.repoScanners[repo] })),
      truncated: job.truncated,
      scannedAt: new Date().toISOString(),
    };
    await this.ctx.storage.put("securityReport", report);
    await this.ctx.storage.delete(["securityJob", "alertsDuringScan"]);
    this.broadcast({ type: "security", at: Date.now() });
  }

  // ---------- RPC: what changed over a period ----------

  /** The last one made for this period, or null. `setup`: what Claude's reviews still need, or null once set up. `making`: the one being made. */
  getRecap(days: Period): Promise<Result<{ recap: Recap | null; setup: ClaudeSetup | null; making: Making | null }>> {
    return asResult(async () => {
      const job = await this.ctx.storage.get<RecapJob>("recapJob");
      return {
        recap: (await this.ctx.storage.get<Recap>(recapKey(days))) ?? null,
        setup: (await this.reviewer()) ? null : claudeSetup(this.env),
        making: job ? { days: job.days, queue: job.repos, reading: job.reading ?? [], done: job.done ?? [] } : null,
      };
    });
  }

  /** Made in the background, a few repos at a time, and to its end even if every tab closes. One at a time. */
  startRecap(days: Period): Promise<Result<void>> {
    return asResult(async () => {
      if (await this.ctx.storage.get("recapJob")) return;
      const max = Number(this.env.TRIAGE_MAX_REPOS) || 50;
      const owners = await this.owners();
      const repos = await this.withAuth((auth) => (this.localMode ? listOwnedRepos(auth, owners, max) : listInstalledRepos(auth, max)));
      if (isMocked(this.env)) repos.push(...(await import("@/mock/recap")).MORE_REPOS);
      const now = Date.now();
      // GitHub's GitTimestamp and run filter take whole seconds.
      const iso = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");
      const recap: Recap = {
        days,
        since: iso(now - days * 86_400_000),
        until: iso(now),
        state: "collecting",
        read: 0,
        total: repos.length,
        repos: [],
      };
      // Checked again: two tabs can ask while GitHub answers.
      if (await this.ctx.storage.get("recapJob")) return;
      const job: RecapJob = {
        id: crypto.randomUUID(),
        days,
        repos,
        done: [],
        reading: repos.slice(0, RECAP_AT_ONCE),
        heads: {},
        reviews: 0,
      };
      await this.ctx.storage.put({ [recapKey(days)]: recap, recapJob: job });
      await this.schedule();
    });
  }

  private async reviewer(): Promise<Reviewer | undefined> {
    if (isMocked(this.env)) return (await import("@/mock/recap")).mockReviewer;
    return claudeReviewer(this.env);
  }

  private async continueRecap(job: RecapJob): Promise<void> {
    const recap = await this.ctx.storage.get<Recap>(recapKey(job.days));
    if (!recap) return void (await this.ctx.storage.delete("recapJob"));
    const reviewer = await this.reviewer();
    if (recap.state === "collecting") await this.collectRecap(job, recap, reviewer);
    else await this.checkReviews(job, recap, reviewer);

    const reviewing = recap.repos.some((r) => r.review?.state === "running");
    if (recap.state !== "collecting") recap.state = reviewing ? "reviewing" : "done";
    if (!(await this.saveRecap(job, recap))) return;
    if (recap.state === "done") {
      await this.ctx.storage.delete(["recapJob", ...Object.keys(job.heads).map(recapPathsKey)]);
    }
    this.broadcast({ type: "recap", at: Date.now() });
  }

  /** False if it was dropped meanwhile (signed out, or a repo is gone): what that deleted isn't brought back. */
  private async saveRecap(job: RecapJob, recap: Recap): Promise<boolean> {
    const current = await this.ctx.storage.get<RecapJob>("recapJob");
    if (!current || current.id !== job.id) {
      await this.ctx.storage.delete(Object.keys(job.heads).map(recapPathsKey));
      return false;
    }
    await this.ctx.storage.put({ [recapKey(job.days)]: recap, recapJob: job });
    return true;
  }

  /**
   * Reads repo after repo, a few at the same time: the next one starts as soon as one is done, and each is saved and shown
   * by itself. It stops starting new ones once the alarm has other work, and goes on from there after that.
   */
  private async collectRecap(job: RecapJob, recap: Recap, reviewer: Reviewer | undefined): Promise<void> {
    const scan = await this.ctx.storage.get<SecurityReport>("securityReport");
    const self = this.env.HUB.get(this.ctx.id);
    const until = Date.now() + RECAP_RUN_MS;
    // One made before this was kept read them in order.
    job.done ??= job.repos.slice(0, recap.read);
    const done = job.done;
    const left = job.repos.filter((repo) => !done.includes(repo));
    const reading = (job.reading = left.splice(0, RECAP_AT_ONCE));
    let dropped = !(await this.saveRecap(job, recap));
    if (dropped) return;
    this.broadcast({ type: "recap", at: Date.now() });

    const readOne = async (repo: string) => {
      if (isMocked(this.env)) await new Promise((resolve) => setTimeout(resolve, mockReadMs(job.repos.indexOf(repo))));
      const read = (await self.readForRecap(repo, recap.since, recap.until)) as Awaited<ReturnType<Hub["readForRecap"]>>;
      if (dropped) return;
      if (read.ok) {
        await this.addToRecap(job, recap, read.data, scan, reviewer);
        done.push(repo);
        recap.read = done.length;
      } else {
        // Signed out or out of quota: every other repo would fail too.
        console.error("hub: recap failed", read.error.message);
        recap.stopped = read.error.message;
      }
    };
    const follow = async (first: string) => {
      for (let repo: string | undefined = first; repo;) {
        await readOne(repo);
        const more: boolean = !dropped && !recap.stopped && left.length > 0 && Date.now() < until && !(await this.otherWorkDue());
        const next: string | undefined = more ? left.shift() : undefined;
        reading.splice(reading.indexOf(repo), 1, ...(next ? [next] : []));
        if (dropped || !(await this.saveRecap(job, recap))) return void (dropped = true);
        this.broadcast({ type: "recap", at: Date.now() });
        repo = next;
      }
    };
    await Promise.all([...reading].map(follow));
    if (recap.stopped || recap.read >= recap.total) recap.state = "reviewing";
  }

  /** Whether the alarm has something to do that shouldn't wait for a whole recap. */
  private async otherWorkDue(): Promise<boolean> {
    const now = Date.now();
    const queue = (await this.ctx.storage.get<Record<string, number>>("queue")) ?? {};
    if (Object.values(queue).some((at) => at <= now)) return true;
    if (await this.ctx.storage.get("securityJob")) return true;
    return this.ctx.getWebSockets().length > 0 && ((await this.ctx.storage.get<number>("nextPollAt")) ?? Infinity) <= now;
  }

  /** The Hub calls this on itself, so that each repo's requests count against a limit of their own, not all against one alarm's. */
  readForRecap(repo: string, since: string, until: string): Promise<Result<Awaited<ReturnType<typeof fetchRepoRecap>>>> {
    return asResult(() => this.withAuth((auth) => fetchRepoRecap(auth, repo, since, until)));
  }

  private async addToRecap(
    job: RecapJob,
    recap: Recap,
    { recap: r, files, head }: Awaited<ReturnType<typeof fetchRepoRecap>>,
    scan: SecurityReport | undefined,
    reviewer: Reviewer | undefined,
  ): Promise<void> {
    // Dependabot's are read with their history; these two only show while open, so the stored scan has them.
    const alerts = (scan?.alerts ?? []).filter((a) => a.repo === r.repo && a.source !== "dependabot" && a.createdAt >= recap.since);
    const flags = alerts.map((a): Flag => ({
      level: a.severity === "critical" || a.severity === "high" ? "danger" : "check",
      title: a.title,
      why: `Found by GitHub's ${a.source === "secret-scanning" ? "secret" : "code"} scanning.`,
      url: a.url,
      by: "rule",
    }));
    r.flags = sortFlags([...flags, ...r.flags]);
    const happened = r.commits || r.flags.length || r.failures.length || r.alerts.length || r.unread.length;
    if (!happened) return;
    if (!scan) r.unread.push("leaked secrets and code scanning alerts (no security scan has run yet)");
    if (reviewer && head && files.length) {
      r.review = await this.startReview(job, r, files, reviewer);
      if (r.review.state === "running") {
        job.heads[r.repo] = head;
        await this.ctx.storage.put(
          recapPathsKey(r.repo),
          files.map((f) => f.filename),
        );
      }
    }
    // Listed in the order of the queue, whichever was read first.
    recap.repos.push(r);
    recap.repos.sort((a, b) => job.repos.indexOf(a.repo) - job.repos.indexOf(b.repo));
  }

  private async startReview(job: RecapJob, r: RepoRecap, files: Parameters<typeof briefFor>[1], reviewer: Reviewer): Promise<Review> {
    if (job.reviews >= REVIEWS_MAX) return { state: "none", reason: `Claude reviews ${REVIEWS_MAX} repos at a time.` };
    job.reviews++;
    const { text, left } = briefFor(r, files);
    // Those without lines are listed already.
    const held = files.filter((f) => f.patch && left.includes(f.filename)).length;
    if (held) r.unread.push(`${held} changed ${held === 1 ? "file" : "files"} Claude wasn't shown (no room, or may hold secrets)`);
    try {
      return { state: "running", session: await reviewer.start(r.repo, text), startedAt: new Date().toISOString() };
    } catch (err) {
      console.error("hub: review failed to start", err);
      return { state: "none", reason: whyNotStarted(err) };
    }
  }

  private async checkReviews(job: RecapJob, recap: Recap, reviewer: Reviewer | undefined): Promise<void> {
    await mapLimit(recap.repos, 5, async (r) => {
      if (r.review?.state !== "running") return;
      const { session, startedAt } = r.review;
      const late = Date.now() - Date.parse(startedAt) > REVIEW_MAX_MS;
      const progress = await reviewer?.check(session).catch((err) => (console.error("hub: review check failed", err), undefined));
      if (progress?.state === "done") {
        const paths = new Set((await this.ctx.storage.get<string[]>(recapPathsKey(r.repo))) ?? []);
        r.flags = sortFlags([...r.flags, ...flagsOfReview(progress.review, paths, (path) => fileUrl(r.repo, job.heads[r.repo], path))]);
        r.review = { state: "done", summary: progress.review.summary };
      } else if (progress?.state === "failed") r.review = { state: "none", reason: progress.reason };
      else if (late || !reviewer) r.review = { state: "none", reason: "Claude took too long." };
    });
  }

  /** Drop repos from the stored scan and any scan in progress; returns the removed alerts' URLs. */
  private async forgetRepos(repos: string[]): Promise<string[]> {
    const gone = new Set(repos.map((r) => r.toLowerCase()));
    const keep = (repo: string) => !gone.has(repo.toLowerCase());
    const removed: string[] = [];
    const report = await this.ctx.storage.get<SecurityReport>("securityReport");
    if (report) {
      removed.push(...report.alerts.filter((a) => !keep(a.repo)).map((a) => a.url));
      await this.ctx.storage.put("securityReport", {
        ...report,
        changedAt: new Date().toISOString(),
        alerts: report.alerts.filter((a) => keep(a.repo)),
        repos: report.repos.filter((r) => keep(r.repo)),
        truncated: report.truncated.filter((t) => keep(t.split(" ")[0])),
      } satisfies SecurityReport);
    }
    const job = await this.ctx.storage.get<SecurityJob>("securityJob");
    // Mid-scan, dropping repos would shift `index`: restart from scratch on the next getSecurity().
    if (job?.repos.some((r) => !keep(r))) await this.ctx.storage.delete("securityJob");
    // Nor what changed in them. One being made would write them back, so it's dropped: ask again.
    for (const days of PERIODS) {
      const recap = await this.ctx.storage.get<Recap>(recapKey(days));
      if (recap?.repos.some((r) => !keep(r.repo)))
        await this.ctx.storage.put(recapKey(days), { ...recap, repos: recap.repos.filter((r) => keep(r.repo)) } satisfies Recap);
    }
    const making = await this.ctx.storage.get<RecapJob>("recapJob");
    if (making?.repos.some((r) => !keep(r))) {
      await this.ctx.storage.delete(["recapJob", recapKey(making.days), ...Object.keys(making.heads).map(recapPathsKey)]);
      this.broadcast({ type: "recap", at: Date.now() });
    }
    return removed;
  }

  // ---------- WebSockets ----------

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const hello = clientHello.safeParse(typeof message === "string" ? safeJson(message) : null);
    if (!hello.success) return;
    const seq = this.seq;
    const lastEventAt = (await this.ctx.storage.get<number>("lastEventAt")) ?? 0;
    const stale = lastEventAt > Date.parse(hello.data.fetchedAt);
    ws.send(JSON.stringify({ type: stale ? "resync" : "welcome", seq, build: __BUILD_ID__ } satisfies ServerMessage));

    // First watcher: start the catch-up poll from now.
    if (!(await this.ctx.storage.get<number>("nextPollAt"))) {
      const now = Date.now();
      await this.ctx.storage.put({
        nextPollAt: now + POLL_MS,
        pollSince: now - POLL_OVERLAP_MS,
        told: { inbox: now, branches: now, workflows: now } satisfies Told,
      });
      await this.schedule();
    }
    if (hasUnfinished(await this.ctx.storage.get<ClaudeRuns>("claudeRuns"))) await this.enqueue(["claude"], CLAUDE_POLL_MS);
    if (isMocked(this.env) && !this.env.MOCK_STILL) await this.enqueue(["mock"], MOCK_FIRST_MS);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    try {
      ws.close(code === 1005 ? 1000 : code, "Closed");
    } catch {
      // already closed
    }
  }

  // ---------- Queue & alarm ----------

  private async enqueue(keys: QueueKey[], delay: number): Promise<void> {
    const queue = (await this.ctx.storage.get<Record<string, number>>("queue")) ?? {};
    const due = Date.now() + delay;
    for (const k of keys) queue[k] = Math.min(queue[k] ?? Infinity, due);
    await this.ctx.storage.put("queue", queue);
    await this.schedule();
  }

  /**
   * One alarm serves the debounce queue, the poll and the security scan; with no tabs open
   * and no scan running, only queued work keeps it alive.
   */
  private async schedule(): Promise<void> {
    const queue = (await this.ctx.storage.get<Record<string, number>>("queue")) ?? {};
    const watching = this.ctx.getWebSockets().length > 0;
    const nextPollAt = watching ? ((await this.ctx.storage.get<number>("nextPollAt")) ?? Infinity) : Infinity;
    // A scan runs to completion (across ticks) even after the last tab closes.
    const nextScanAt = (await this.ctx.storage.get<SecurityJob>("securityJob")) ? Date.now() + SECURITY_SCAN_TICK_MS : Infinity;
    // So does a recap, which Claude is paid for by then.
    const recapJob = await this.ctx.storage.get<RecapJob>("recapJob");
    const collecting = recapJob && (await this.ctx.storage.get<Recap>(recapKey(recapJob.days)))?.state === "collecting";
    const nextRecapAt = recapJob ? Date.now() + (collecting ? RECAP_TICK_MS : this.reviewTick) : Infinity;
    const next = Math.min(nextPollAt, nextScanAt, nextRecapAt, ...Object.values(queue));
    if (Number.isFinite(next)) await this.ctx.storage.setAlarm(next);
    else await this.ctx.storage.deleteAlarm();
  }

  private get reviewTick(): number {
    return isMocked(this.env) ? 1_500 : REVIEW_TICK_MS;
  }

  async alarm(): Promise<void> {
    const now = Date.now();
    const queue = (await this.ctx.storage.get<Record<string, number>>("queue")) ?? {};
    const due = Object.keys(queue).filter((k) => queue[k] <= now + 50) as QueueKey[];
    for (const k of due) delete queue[k];
    await this.ctx.storage.put("queue", queue);

    const watching = this.ctx.getWebSockets().length > 0;
    if (!watching) {
      await this.ctx.storage.delete(["nextPollAt", "pollSince", "told"]);
    } else {
      // Token gone or GitHub down: the tabs keep what they have, and a later event or tick retries.
      const attempt = (what: string, work: () => Promise<void>) => work().catch((err) => console.error(`hub: ${what} failed`, err));
      const items = due.filter(isItemKey);
      if (items.length) await attempt("flush", () => this.flush(items));
      const rereads = new Set(due.filter((k): k is Reread => k === "inbox" || k === "activity" || k === "branches" || k === "workflows"));
      let claude = due.includes("claude");
      if (((await this.ctx.storage.get<number>("nextPollAt")) ?? Infinity) <= now) {
        await this.ctx.storage.put("nextPollAt", now + POLL_MS);
        await attempt("status", () => this.sendStatus());
        await attempt("poll", () => this.poll(now));
        for (const key of await this.outOfDate(now)) rereads.add(key);
        claude = true;
        await attempt("security", () => this.rescan(now));
      }
      for (const key of rereads) await attempt(key, () => this.reread(key));
      if (claude) await attempt("claude", () => this.checkClaude());
      if (due.includes("mock")) await attempt("mock", () => this.mockEvent());
    }

    const job = await this.ctx.storage.get<SecurityJob>("securityJob");
    if (job) {
      try {
        await this.continueSecurityScan(job);
      } catch (err) {
        // Token gone or GitHub down: drop the checkpoint; the next getSecurity() retries.
        console.error("hub: security scan failed", err);
        await this.ctx.storage.delete("securityJob");
      }
    }
    const recapJob = await this.ctx.storage.get<RecapJob>("recapJob");
    if (recapJob) {
      try {
        await this.continueRecap(recapJob);
      } catch (err) {
        console.error("hub: recap failed", err);
        const recap = await this.ctx.storage.get<Recap>(recapKey(recapJob.days));
        if (recap)
          await this.ctx.storage.put(recapKey(recapJob.days), { ...recap, state: "done", stopped: toFailure(err).message } satisfies Recap);
        await this.ctx.storage.delete(["recapJob", ...Object.keys(recapJob.heads).map(recapPathsKey)]);
        this.broadcast({ type: "recap", at: Date.now() });
      }
    }
    await this.schedule();
  }

  /** Tabs get the build and the request budgets from here, so none of them has to ask on its own. */
  private async sendStatus(): Promise<void> {
    const limits = await this.getRateLimits();
    this.send({ type: "status", seq: this.seq, at: Date.now(), build: __BUILD_ID__, limits: limits.ok ? limits.data : undefined });
  }

  /** What an open tab would otherwise show for too long: nothing announces a follow, a lost delivery, or anything in local mode. */
  private async outOfDate(now: number): Promise<Reread[]> {
    const activity = await this.ctx.storage.get<Activity>("activity");
    // By when the tabs were last told, not by the stored copy's age: another tab's load renews that without telling them.
    const told = (await this.ctx.storage.get<Told>("told")) ?? {};
    return [
      ...(now - (told.inbox ?? 0) >= INBOX_REREAD_MS ? (["inbox"] as const) : []),
      // Missing: a star came in and reading it back failed.
      ...(!activity || now - Date.parse(activity.fetchedAt) >= ACTIVITY_MAX_AGE_MS ? (["activity"] as const) : []),
      ...(now - (told.branches ?? 0) >= BRANCHES_MAX_AGE_MS ? (["branches"] as const) : []),
      ...(now - (told.workflows ?? 0) >= this.workflowsMaxAge ? (["workflows"] as const) : []),
    ];
  }

  /** Reread here first, then the tabs are told: each tab asking GitHub itself spent the hourly budget. */
  private async reread(key: Reread): Promise<void> {
    // Tells them itself, if there's anything new.
    if (key === "activity") return void (await this.getActivity());
    const result = await (key === "inbox" ? this.getInbox() : key === "branches" ? this.getBranches() : this.getWorkflows());
    // Failed: a tab asking would only make GitHub fail again. For branches the old list was marked out of date, so it says so.
    if (key !== "branches" && (!result.ok || result.data.stale)) return;
    this.broadcast({ type: key, at: Date.now() });
    const told = (await this.ctx.storage.get<Told>("told")) ?? {};
    await this.ctx.storage.put("told", { ...told, [key]: Date.now() } satisfies Told);
  }

  /** Previews and the demo get no webhooks, so live changes would never show there. */
  private async mockEvent(): Promise<void> {
    const event = await this.withAuth((auth) => write<{ key: SubjectKey; last: boolean }>(auth, "POST", "/mock/next", {}));
    if (!event) return;
    const at = Date.now();
    await this.ctx.storage.put({ lastEventAt: at, inboxChangedAt: at });
    await this.flush([event.key]);
    await this.getWorkflows({ force: true });
    this.broadcast({ type: "workflows", at });
    if (!event.last) await this.enqueue(["mock"], MOCK_NEXT_MS);
  }

  /** Runs move on GitHub without a webhook in local mode, or when a delivery is missed. */
  private async checkClaude(): Promise<void> {
    if (!(await this.ctx.storage.get("claudeRuns"))) return;
    const after = await this.getClaudeRuns();
    if (!after.ok) return;
    if (hasUnfinished(after.data)) await this.enqueue(["claude"], CLAUDE_POLL_MS);
  }

  private async rescan(now: number): Promise<void> {
    const report = await this.ctx.storage.get<SecurityReport>("securityReport");
    if (!report || (await this.ctx.storage.get<SecurityJob>("securityJob"))) return;
    const every = this.localMode ? SECURITY_SCAN_INTERVAL_MS : SECURITY_RESCAN_MS;
    if (now - Date.parse(report.scannedAt) >= every) await this.startSecurityScan();
  }

  private async flush(keys: ItemKey[]): Promise<void> {
    const subjects = keys.filter((k): k is SubjectKey => k.includes("#"));
    const ctx = await this.sectionContext();
    const at = Date.now();

    if (subjects.length) {
      const items = await this.withAuth((auth) => fetchSubjects(auth, subjects));
      for (const [key, item] of items) {
        if (item) this.sendItem(item, ctx, at);
        else this.broadcast({ type: "gone", at, urls: subjectUrls(key) });
      }
    }

    for (const k of keys.filter((k) => /^prs2?:/.test(k))) {
      const [kind, repo] = k.split(/:(.*)/) as [string, string];
      const prs = await this.withAuth((auth) => fetchOpenPrs(auth, repo));
      // Only PRs you'd see anyway; a push doesn't move others into your inbox.
      for (const pr of prs) if (sectionsFor(pr, ctx).length) this.sendItem(pr, ctx, at);
      if (kind === "prs") await this.enqueue([`prs2:${repo}`], MERGEABLE_RECHECK_MS);
    }

    // The recheck after a push counts too: that's when its checks have started.
    const owners = new Set(ctx.owners.map((o) => o.toLowerCase()));
    const repos = [...new Set(keys.filter((k) => /^(main|prs2):/.test(k)).map((k) => k.slice(k.indexOf(":") + 1)))];
    const yours = repos.filter((repo) => owners.has(repo.split("/")[0].toLowerCase()));
    if (!yours.length) return;
    const branches = await this.withAuth((auth) => fetchDefaultBranches(auth, yours));
    for (const [repo, branch] of branches) this.broadcast({ type: "default-branch", at, repo, branch });
  }

  private async poll(now: number): Promise<void> {
    const since = (await this.ctx.storage.get<number>("pollSince")) ?? now - POLL_OVERLAP_MS;
    const iso = new Date(since).toISOString().replace(/\.\d{3}Z$/, "Z");
    const [items, ctx] = await Promise.all([this.withAuth((auth) => fetchRecentlyUpdated(auth, iso)), this.sectionContext()]);
    // Only once it worked: after an hour without quota, the next poll looks back over all of it.
    await this.ctx.storage.put("pollSince", now - POLL_OVERLAP_MS);
    for (const item of items) this.sendItem(item, ctx, now);
  }

  private sendItem(item: PullRequest | Issue, ctx: SectionContext, at: number): void {
    this.broadcast({ type: "item", at, item, sections: sectionsFor(item, ctx) });
  }

  private broadcast(msg: Outgoing): void {
    if (!this.ctx.getWebSockets().length) return;
    // Storage writes are ordered and cached in memory, so no await is needed here.
    const seq = ++this.seq;
    void this.ctx.storage.put("seq", seq);
    this.send({ ...msg, seq });
  }

  private send(msg: ServerMessage): void {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        // closing; its client will resync on reconnect
      }
    }
  }

  // ---------- GitHub ----------

  /** No sign-in: the fake GitHub, or local development with a personal token from `.dev.vars`. */
  private get localMode(): boolean {
    return isMocked(this.env) || !this.env.GITHUB_CLIENT_ID;
  }

  /** What you did is replayed after the Hub leaves memory, and forgotten an hour after the first change. */
  private async mockGitHub(): Promise<typeof fetch> {
    const expired = (log: MockLog) => log.writes.length > 0 && Date.now() - log.since > MOCK_RESET_MS;
    if (this.mock && !expired(this.mock.log)) return this.mock.fetch;
    const { createMockGitHub } = await import("@/mock/github");
    const stored = await this.ctx.storage.get<MockLog>("mockLog");
    // Another request may have made it while this one waited.
    if (this.mock && !expired(this.mock.log)) return this.mock.fetch;
    const log: MockLog = stored && !expired(stored) ? stored : { since: 0, writes: [] };
    const record = (write: MockWrite) => {
      if (!log.writes.length) log.since = Date.now();
      log.writes.push(write);
      void this.ctx.storage.put("mockLog", log);
    };
    this.mock = { fetch: createMockGitHub(log.writes, record), log };
    return this.mock.fetch;
  }

  /** Once GraphQL's budget is spent, nothing more is asked of it until it resets. */
  private async withAuth<T>(fn: (auth: GitHubAuth) => Promise<T>): Promise<T> {
    const graphqlPausedUntil = await this.ctx.storage.get<number>("graphqlPausedUntil");
    try {
      return await this.withToken((auth) => fn({ ...auth, graphqlPausedUntil }));
    } catch (err) {
      if (err instanceof RateLimitError && err.resetAt !== graphqlPausedUntil) {
        await this.ctx.storage.put("graphqlPausedUntil", err.resetAt);
      }
      throw err;
    }
  }

  private async withToken<T>(fn: (auth: GitHubAuth) => Promise<T>): Promise<T> {
    if (isMocked(this.env)) {
      return fn({ token: "mock", fetch: await this.mockGitHub() });
    }
    const api = this.env.GITHUB_API_URL || undefined;
    if (this.localMode) {
      const token = this.env.GITHUB_TOKEN?.trim();
      if (!token) throw new MissingTokenError("No GitHub token. Put GITHUB_TOKEN in .dev.vars (see .dev.vars.example).");
      return fn({ token, api });
    }
    const token = await this.tokens.get();
    if (!token) throw new MissingTokenError();
    try {
      return await fn({ token, api });
    } catch (err) {
      if (!(err instanceof GitHubError && err.status === 401)) throw err;
      const fresh = await this.tokens.get(true);
      if (!fresh) throw err;
      return fn({ token: fresh, api });
    }
  }

  /** Signed-in login (OAuth), or the personal token's owner (local mode, looked up once). */
  private async viewerLogin(): Promise<string> {
    if (!this.localMode) {
      const tokens = await this.ctx.storage.get<StoredTokens>("tokens");
      if (!tokens) throw new MissingTokenError();
      return tokens.login;
    }
    let login = await this.ctx.storage.get<string>("localLogin");
    if (!login) {
      login = await this.withAuth(fetchViewerLogin);
      await this.ctx.storage.put("localLogin", login);
    }
    return login;
  }

  private async sectionContext(): Promise<SectionContext> {
    const viewer = await this.viewerLogin();
    let teams = await this.ctx.storage.get<{ list: string[]; at: number }>("teams");
    if (!teams || Date.now() - teams.at > TEAMS_TTL_MS) {
      const list = await this.withAuth((auth) => fetchTeams(auth, viewer)).catch(() => teams?.list ?? []);
      teams = { list, at: Date.now() };
      await this.ctx.storage.put("teams", teams);
    }
    return { viewer, owners: [viewer, ...splitList(this.env.TRIAGE_OWNERS)], teams: teams.list };
  }
}

/** Whether Claude still has to answer or finish one of these. */
const hasUnfinished = (runs: ClaudeRuns = {}) => Object.values(runs).some((r) => isActiveRun(r) && r.state !== "branch");

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
