import { ArrowUp, RefreshCw } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { addReading, catchUp, queryClient, useDeployedBuild, useInbox } from "@/client/api";
import { connected } from "@/client/connection";
import { sync, useSyncing } from "@/client/sync";
import { Button } from "@/components/ui/button";
import { serverEnvelope, type ServerMessage } from "@/edge/protocol";
import type { ActionEffect } from "@/lib/actions";
import { isNewerBuild, type AlertPatch, type BranchPatch, type ItemPatch } from "@/lib/live";
import { ago } from "@/lib/triage";
import { cn } from "@/lib/utils";

/*
 * Live updates from the Hub Durable Object over /api/live. One socket per tab, held in
 * this module so every panel reads the same patches, and nothing else polls while it's up
 * (see `connected`). Patches are keyed by URL and only
 * overlay the fetched snapshot; when anything might have been missed (a gap in `seq`, or
 * events while no tab was open), the tab resyncs by running Refresh once.
 */

type Status = "off" | "connecting" | "live" | "offline";
type State = {
  status: Status;
  items: ReadonlyMap<string, ItemPatch>;
  alerts: ReadonlyMap<string, AlertPatch>;
  /** How default branches' checks stand, by repo. */
  branches: ReadonlyMap<string, BranchPatch>;
  /** URLs that changed while the tab was hidden: counted in the tab title until you come back. */
  unseen: ReadonlySet<string>;
  /** When the connection last dropped out of live: the board was current up to then. */
  lastLiveAt?: number;
  /** When the connection went down (cleared once live again); 0 when it's down for good. */
  downSince?: number;
  /** A newer build was deployed than the one this tab is running. */
  outdated?: boolean;
  /** The latest change, in words, for screen readers (see LiveAnnouncer). */
  announcement?: string;
};

const OFF: State = {
  status: "off",
  items: new Map(),
  alerts: new Map(),
  branches: new Map(),
  unseen: new Set(),
};
let state: State = OFF;
const listeners = new Set<() => void>();

function update(fn: (s: State) => State) {
  const before = state.unseen.size;
  state = fn(state);
  if (state.unseen.size !== before) showUnseenInTitle(state.unseen.size);
  if (connected.get() !== (state.status === "live")) connected.set(state.status === "live");
  listeners.forEach((l) => l());
}

// ---------- Changes you missed ----------

let baseTitle: string | undefined;
function showUnseenInTitle(n: number) {
  baseTitle ??= document.title;
  document.title = n ? `(${n}) ${baseTitle}` : baseTitle;
}

/**
 * A patch for `url` arrived: if nobody can see it land, remember it for when they're back;
 * if they can, say what changed for anyone who can't see its mark.
 */
function markIfHidden(url: string, words: string) {
  if (document.visibilityState !== "hidden") return update((s) => ({ ...s, announcement: words }));
  update((s) => (s.unseen.has(url) ? s : { ...s, unseen: new Set(s.unseen).add(url) }));
}

function onVisible() {
  if (document.visibilityState !== "visible" || !state.unseen.size) return;
  update((s) => ({ ...s, unseen: new Set() }));
}

export function useLive(): State {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => state,
    () => OFF,
  );
}

// ---------- Connection ----------

let socket: WebSocket | undefined;
let users = 0;
let retry: ReturnType<typeof setTimeout> | undefined;
let backoff = 1_000;
let lastSeq = 0;
/** Everything up to here is already on screen: the snapshot's fetch time, then each patch's. */
let knownUpTo = 0;
let resyncing = false;
/**
 * An attempt that hasn't opened by then is dropped and retried: a port forward (devcontainer,
 * tunnel) can accept the connection while the server is down and never answer or close it.
 */
const CONNECT_TIMEOUT_MS = 5_000;

function connect() {
  clearTimeout(retry);
  update((s) => ({ ...s, status: "connecting" }));
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
  socket = ws;
  const opening = setTimeout(() => ws.close(), CONNECT_TIMEOUT_MS);

  ws.onopen = () => {
    clearTimeout(opening);
    ws.send(JSON.stringify({ type: "hello", fetchedAt: new Date(knownUpTo).toISOString() }));
  };
  ws.onmessage = (e) => {
    const env = serverEnvelope.safeParse(JSON.parse(String(e.data)));
    if (env.success) receive(env.data as unknown as ServerMessage);
  };
  ws.onclose = (e) => {
    clearTimeout(opening);
    if (socket !== ws) return;
    socket = undefined;
    // 4001: signed out elsewhere. No point reconnecting.
    const lastLiveAt = (s: State) => (s.status === "live" ? Date.now() : s.lastLiveAt);
    if (!users || e.code === 4001) {
      return update((s) => ({
        ...s,
        status: e.code === 4001 ? "offline" : "off",
        lastLiveAt: lastLiveAt(s),
        downSince: e.code === 4001 ? 0 : s.downSince,
      }));
    }
    update((s) => ({ ...s, status: "offline", lastLiveAt: lastLiveAt(s), downSince: s.downSince ?? Date.now() }));
    retry = setTimeout(connect, backoff);
    backoff = Math.min(backoff * 2, 30_000);
  };
}

/** Refetch from the Hub, which has it already: what changed is too much, or too rare, to send. */
const REFETCH: Partial<Record<ServerMessage["type"], string>> = {
  activity: "activity",
  branches: "branches",
  claude: "claude",
  inbox: "inbox",
  recap: "recap",
  security: "security",
  workflows: "workflows",
};

/** What the inspector shows of an item isn't in the push. Changed or not, the open one is asked for once. */
function refreshDetail(url: string) {
  // After the render, which may already be asking for the changed item under its new key.
  setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["detail", url] }, { cancelRefetch: false }));
}

function receive(msg: ServerMessage) {
  if (msg.type === "welcome" || msg.type === "resync" || msg.type === "status") {
    // Something was sent while this tab was away, or never got here.
    const missed = lastSeq > 0 && msg.seq !== lastSeq;
    lastSeq = msg.seq;
    // A Hub from before build IDs sends none: nothing to compare against.
    const outdated = msg.build !== undefined && isNewerBuild(msg.build, __BUILD_ID__);
    if (msg.type === "status") {
      if (msg.limits) queryClient.setQueryData(["rate-limits"], { ok: true, data: msg.limits });
      if (outdated) update((s) => ({ ...s, outdated }));
    } else {
      backoff = 1_000;
      update((s) => ({ ...s, status: "live", downSince: undefined, outdated: s.outdated || outdated }));
    }
    if (missed || msg.type === "resync") resync();
    return;
  }
  const gap = msg.seq !== lastSeq + 1;
  lastSeq = msg.seq;
  knownUpTo = Math.max(knownUpTo, msg.at);

  if (msg.type === "item") {
    const { item, sections, at } = msg;
    update((s) => {
      const prev = s.items.get(item.url);
      // Poll windows overlap: an identical repeat keeps its old time so nothing renders again.
      const same = prev && JSON.stringify(prev.item) === JSON.stringify(item) && prev.sections.join() === sections.join();
      return same ? s : { ...s, items: new Map(s.items).set(item.url, { at, item, sections }) };
    });
    markIfHidden(item.url, `Updated: ${item.title}, ${item.repo}`);
    refreshDetail(item.url);
  } else if (msg.type === "gone") {
    update((s) => {
      const items = new Map(s.items);
      for (const url of msg.urls) items.set(url, { at: msg.at, item: null, sections: [] });
      return { ...s, items };
    });
  } else if (msg.type === "alert") {
    update((s) => ({ ...s, alerts: new Map(s.alerts).set(msg.alert.url, { at: msg.at, alert: msg.alert }) }));
    markIfHidden(msg.alert.url, `Security alert: ${msg.alert.title}, ${msg.alert.repo}`);
    refreshDetail(msg.alert.url);
  } else if (msg.type === "alert-gone") {
    update((s) => ({ ...s, alerts: new Map(s.alerts).set(msg.url, { at: msg.at, alert: null }) }));
  } else if (msg.type === "default-branch") {
    const { repo, branch, at } = msg;
    update((s) => ({ ...s, branches: new Map(s.branches).set(repo, { at, branch }) }));
  } else if (msg.type === "score") {
    addReading(msg.reading);
  } else {
    void queryClient.invalidateQueries({ queryKey: [REFETCH[msg.type]] });
  }
  if (gap) resync();
}

/**
 * What your own action changed, straight from its answer: it shows at once even while offline.
 * The live connection sends the same change to every tab; the repeat is ignored.
 */
export function applyEffect({ at, item, alertGone }: ActionEffect) {
  update((s) => ({
    ...s,
    items: item ? new Map(s.items).set(item.url, { at, item: item.item, sections: item.sections }) : s.items,
    alerts: alertGone ? new Map(s.alerts).set(alertGone, { at, alert: null }) : s.alerts,
  }));
}

/** The new snapshot supersedes older patches. */
function resync() {
  if (resyncing) return;
  resyncing = true;
  void catchUp()
    .catch(() => {}) // offline: the next reconnect asks again
    .finally(() => (resyncing = false));
}

/**
 * Keep a live connection while mounted. `fetchedAt` is the snapshot the page rendered;
 * patches it already includes are dropped. Not the alerts': those are read on their own,
 * and `overlayAlerts` skips the ones that reading has.
 */
export function useLiveConnection(enabled: boolean, fetchedAt: string) {
  useEffect(() => {
    const at = Date.parse(fetchedAt);
    knownUpTo = Math.max(knownUpTo, at);
    const prune = <P extends { at: number }>(m: ReadonlyMap<string, P>) => new Map([...m].filter(([, p]) => p.at > at));
    update((s) => ({ ...s, items: prune(s.items), branches: prune(s.branches) }));
  }, [fetchedAt]);

  useEffect(() => {
    if (!enabled) return;
    let started = false;
    const start = () => {
      started = true;
      users++;
      if (!socket) connect();
    };
    // Wait for `load`: a socket opened while the page is still loading can keep the
    // browser's loading indicator spinning for as long as the socket stays open.
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("load", start);
      document.removeEventListener("visibilitychange", onVisible);
      if (!started || --users) return;
      clearTimeout(retry);
      socket?.close(1000);
    };
  }, [enabled]);
}

/** Re-render every `ms` while `on`, so relative times stay true. */
function useTick(on: boolean, ms = 30_000) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setTick((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [on, ms]);
}

/**
 * A dropped socket usually reconnects within a second or two (dev cold starts, a deploy, a
 * network blip); only call it offline once it has stayed down this long.
 */
const OFFLINE_GRACE_MS = 5_000;
const downFor = (since: number) => Date.now() - since;

/** Re-render once when the grace period runs out. */
function useGraceEnd(downSince: number | undefined) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (downSince === undefined) return;
    const left = OFFLINE_GRACE_MS - downFor(downSince);
    if (left <= 0) return;
    const id = setTimeout(() => setTick((n) => n + 1), left);
    return () => clearTimeout(id);
  }, [downSince]);
}

/** A drop within the grace period says nothing yet; after it, attempts to reconnect stay "Offline". */
function useIsOffline(): boolean {
  const { status, downSince } = useLive();
  useGraceEnd(downSince);
  return status !== "live" && downSince !== undefined && downFor(downSince) >= OFFLINE_GRACE_MS;
}

/** Only while changes can't come by themselves. */
export function SyncButton() {
  const syncing = useSyncing();
  if (!useIsOffline()) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={syncing}
      onClick={() => void sync()}
      title="Refetch everything from GitHub (r)"
      aria-label={syncing ? "Syncing" : "Sync"}
      className="text-amber hover:text-amber"
    >
      <RefreshCw data-icon="inline-start" className={cn(syncing && "animate-spin motion-reduce:animate-none")} />
      {/* Both labels share one grid cell so the button never changes width (no layout shift). */}
      <span className="hidden sm:grid">
        <span aria-hidden className="invisible col-start-1 row-start-1">
          Syncing
        </span>
        <span className="col-start-1 row-start-1">{syncing ? "Syncing" : "Sync"}</span>
      </span>
    </Button>
  );
}

/**
 * Header status, only when the board may be out of date: offline, it says when it was last current.
 * Live is the normal case, so nothing shows; a screen reader is told.
 */
export function LiveStatus() {
  const { status, lastLiveAt } = useLive();
  const offline = useIsOffline();
  const syncing = useSyncing();
  const inbox = useInbox();
  const fetchedAt = inbox.data?.ok ? Date.parse(inbox.data.data.fetchedAt) : undefined;
  const currentAt = Math.max(lastLiveAt ?? 0, fetchedAt ?? 0) || undefined;
  const outdated = inbox.data?.ok && inbox.data.data.outdated;
  useTick((offline || !!outdated) && currentAt !== undefined);
  const since = currentAt === undefined ? undefined : ago(new Date(currentAt).toISOString());

  if (outdated) {
    return (
      <span role="status" className="block truncate text-xs text-muted-foreground">
        Updating <span className="max-sm:hidden">your list</span> from {since}
      </span>
    );
  }
  // Asked for with the keyboard, where no button shows it's under way.
  if (syncing && !offline) {
    return (
      <span role="status" className="block text-xs text-muted-foreground">
        Syncing
      </span>
    );
  }
  if (offline) {
    return (
      <span
        role="status"
        title={`Offline: reconnecting. Sync for the latest.${since ? ` Last current ${since}.` : ""}`}
        className="flex min-w-0 items-center gap-1.5 text-xs whitespace-nowrap text-amber"
      >
        <span className="size-2 shrink-0 rounded-full bg-amber" />
        <span className="truncate">Offline{since && `, last current ${since}`}</span>
      </span>
    );
  }
  return status === "live" ? (
    <span role="status" className="sr-only">
      Live
    </span>
  ) : null;
}

/** Reads each live change aloud, politely: the mark on a row says nothing by itself. */
export function LiveAnnouncer() {
  const { announcement } = useLive();
  return (
    <div aria-live="polite" className="sr-only">
      {announcement}
    </div>
  );
}

/** Shown once a newer build is deployed: this tab keeps working, but reloading picks up the new one. */
export function NewVersion() {
  const { outdated } = useLive();
  const deployed = useDeployedBuild().data?.build;
  if (!outdated && (deployed === undefined || !isNewerBuild(deployed, __BUILD_ID__))) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      title="A new version of GitHub Triage was deployed. Reload to use it."
      onClick={() => location.reload()}
      className="bg-pink-wash hover:bg-primary/20 motion-safe:animate-[appear_0.4s_ease-out] dark:hover:bg-primary/25"
    >
      <ArrowUp data-icon="inline-start" className="text-primary" />
      Update
    </Button>
  );
}
