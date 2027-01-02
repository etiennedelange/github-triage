import { Dialog } from "radix-ui";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";

import { useActivity, useBranches, useInbox, useSecurity, useSession } from "@/client/api";
import { useMarks } from "@/client/marks";
import { markSeen, observe, useNews } from "@/client/news";
import { useNow } from "@/client/now";
import { createStore } from "@/client/store";
import { CHANGES, filterHref, navigate, openInbox, parseFilters, useFilters, useNothingOpen, usePage } from "@/client/url";
import type { Activity } from "@/lib/github/activity";
import type { BranchReport } from "@/lib/github/branches";
import type { Inbox } from "@/lib/github/inbox";
import type { SecurityReport } from "@/lib/github/security";
import { overlayAlerts, overlayItems, overlayRepos } from "@/lib/live";
import { withCleared } from "@/lib/news";
import { gainsOf, scoreOf } from "@/lib/score";
import { ago, STALE_DAYS, type InboxSection, type Issue, type PullRequest } from "@/lib/triage";
import { facets as facetsOf, groupItems, matches, rankRepos, repoHealth, workItems, type QueueId, type WorkItem } from "@/lib/workbench";
import { paneWidths, type Pane } from "@/lib/panes";
import { cn } from "@/lib/utils";

import { Changes } from "./changes";
import { CommandBar } from "./command-bar";
import {
  botsOpen,
  overlay,
  railPeek,
  ROOM_FOR_RAIL,
  ROOM_TO_SPARE,
  useRailChoice,
  WorkbenchContext,
  type Workbench as WorkbenchValue,
} from "./context";
import { ActionDialog, Toasts } from "./dialogs";
import { Divider, panes } from "./divider";
import { NothingOpen } from "./empty";
import { folded, setOpen, useFold } from "./fold";
import { Health } from "./health";
import { Header, useLowBudgets } from "./header";
import { Inspector, InspectorSkeleton } from "./inspector";
import { useLive, useLiveConnection } from "./live";
import { loaded, type Loaded } from "./loaded";
import { Rail, RailSkeleton } from "./rail";
import { rowId } from "./row";
import { useScoreLine } from "./score";
import { SecurityCoverage, securityNotice } from "./security-notes";
import { Shortcuts } from "./shortcuts";
import { ErrorCard, quotaBackAt, StaleNotice } from "./states";
import { OnGitHub, Stream, StreamSkeleton } from "./stream";
import { Tour } from "./tour";
import type { Warning } from "./warnings";

/** The inbox comes first; alerts, branches and stars are queries of their own that fill in as they land. */
export function Workbench() {
  const inbox = useInbox();
  const oauth = useSession().data?.oauth ?? false;
  const page = usePage();
  if (inbox.data?.ok) return <Loaded inbox={inbox.data.data} oauth={oauth} />;
  const error = inbox.data ? inbox.data.error : inbox.isError ? { kind: "unexpected" as const, message: inbox.error.message } : undefined;
  return (
    <>
      <Shell
        header={<Header />}
        rail={error ? null : <RailSkeleton />}
        stream={
          error ? (
            <div className="p-6">
              <ErrorCard error={error} oauth={oauth} onRetry={() => void inbox.refetch()} />
            </div>
          ) : (
            <StreamSkeleton />
          )
        }
        inspector={page ? undefined : error ? null : <InspectorSkeleton />}
      />
      <Shortcuts />
    </>
  );
}

const useMedia = (query: string) =>
  useSyncExternalStore(
    (l) => {
      const media = matchMedia(query);
      media.addEventListener("change", l);
      return () => media.removeEventListener("change", l);
    },
    () => matchMedia(query).matches,
    () => true,
  );
const useScreenWidth = () =>
  useSyncExternalStore(
    (l) => (window.addEventListener("resize", l), () => window.removeEventListener("resize", l)),
    () => window.innerWidth,
    () => 1280,
  );
const useWide = () => useMedia("(min-width: 64rem)");

/**
 * The list and the page it opens. Below 1024px the page slides over the list. Pages have the width to themselves,
 * and so has an item while it's `full`. You can drag the lines between them.
 */
function Shell({
  header,
  rail,
  stream,
  inspector,
  full: wanted = false,
}: Record<"header" | "rail" | "stream", ReactNode> & { inspector?: ReactNode; full?: boolean }) {
  const wide = useWide();
  const roomForRail = useMedia(ROOM_FOR_RAIL);
  const roomToSpare = useMedia(ROOM_TO_SPARE);
  const chosenRail = useRailChoice() ?? roomToSpare;
  const docked = (railPeek.useValue() || chosenRail) && roomForRail;
  const over = overlay.useValue();
  const reading = wide && inspector !== undefined;
  const full = reading && wanted;
  const { ref: aside, shown: railShown } = useFold<HTMLElement>(docked, "width");
  const chosen = panes.useValue();
  const [drag, setDrag] = useState<{ pane: Pane; width: number }>();
  const { rail: railSize, list: listSize } = paneWidths(useScreenWidth(), drag ? { ...chosen, [drag.pane]: drag.width } : chosen, docked);
  const divider = (pane: Pane) => ({
    pane,
    dragging: drag?.pane === pane,
    onDrag: (width: number | undefined) => setDrag(width === undefined ? undefined : { pane, width }),
  });
  return (
    <div className="flex h-dvh flex-col">
      <a
        href={full ? "#item" : "#stream"}
        className="sr-only rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-50"
      >
        Skip to the content
      </a>
      {header}
      <div className="flex min-h-0 flex-1">
        {railShown && (
          <aside
            ref={aside}
            aria-label="Queues and repos"
            data-tour="rail"
            inert={!docked}
            style={{ width: railSize.width }}
            className="shrink-0 border-r bg-card"
          >
            {/* As wide as ever while the pane folds, so nothing in it wraps. */}
            <div className="flex h-full flex-col" style={{ width: railSize.width - 1 }}>
              {rail}
            </div>
          </aside>
        )}
        {docked && <Divider label="Width of queues and repos" {...divider("rail")} {...railSize} />}
        <main
          id="stream"
          tabIndex={-1}
          style={reading ? { width: listSize.width } : undefined}
          className={cn(
            "@container relative min-w-0 scroll-pt-28 scroll-pb-4 overflow-y-auto outline-none",
            full ? "hidden" : reading ? "shrink-0" : "flex-1",
          )}
        >
          {stream}
        </main>
        {reading && !full && <Divider label="Width of the list" {...divider("list")} {...listSize} />}
        {reading && (
          <aside
            id="item"
            tabIndex={-1}
            aria-label="Selected item"
            className={cn("flex min-w-0 flex-1 flex-col bg-card outline-none", !full && "border-l")}
          >
            {inspector}
          </aside>
        )}
      </div>
      <Slide open={over === "rail" && !docked} side="left" title="Queues and repos">
        {rail}
      </Slide>
      {!wide && (
        <Slide open={over === "inspector" && inspector !== undefined} side="right" title="Selected item">
          {inspector}
        </Slide>
      )}
    </div>
  );
}

function Slide({ open, side, title, children }: { open: boolean; side: "left" | "right"; title: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && overlay.set(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55 data-open:animate-in data-open:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className={
            side === "left"
              ? "fixed inset-y-0 left-0 z-40 flex w-72 max-w-[85vw] flex-col border-r bg-card outline-none data-open:animate-in data-open:slide-in-from-left motion-reduce:animate-none"
              : "fixed inset-y-0 right-0 z-40 flex w-full sm:w-[min(42rem,90vw)] flex-col border-l bg-card outline-none data-open:animate-in data-open:slide-in-from-right motion-reduce:animate-none"
          }
        >
          <div className="flex h-11 shrink-0 items-center justify-between border-b pr-2 pl-4 text-sm">
            <Dialog.Title className="font-medium">{title}</Dialog.Title>
            <Dialog.Close className="cursor-pointer rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
              Close
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The item you're on, and where it was: when it leaves the list, its place passes to the next one.
 * `at`: when you opened it. `closed`: you closed it, so nothing is selected until you open one.
 */
const selection = createStore<{ id?: string; index: number; view?: string; closed?: boolean; at?: number }>({ index: 0 });
const openItem = (now: { id: string; index: number; view: string }) => selection.set({ ...now, at: Date.now() });

/** The view in which the open item has the list's room too: go elsewhere and the list is there again. */
const widened = createStore<string | null>(null);

/** `value` once it has stayed the same for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}

/** Which queues each list fills, and what to call it. */
const SECTION_OF: Record<InboxSection, { queues: QueueId[]; what: string }> = {
  review: { queues: ["review"], what: "review requests" },
  mine: { queues: ["action", "merge", "waiting"], what: "of your pull requests" },
  incoming: { queues: ["incoming", "merge"], what: "incoming pull requests" },
  assigned: { queues: ["assigned"], what: "issues assigned to you" },
  untriaged: { queues: ["intake"], what: "unassigned issues" },
};

const useVisible = () =>
  useSyncExternalStore(
    (l) => (document.addEventListener("visibilitychange", l), () => document.removeEventListener("visibilitychange", l)),
    () => document.visibilityState === "visible",
    () => true,
  );

/** How long a change stays marked when it happens to the item you're reading. */
const READ_MS = 4_500;

/** Clears the mark of the item you're reading. `openedAt`: when you chose it, if you did. */
function useSeen(reading: WorkItem | undefined, openedAt = 0) {
  const news = useNews().get(reading?.id ?? "");
  const visible = useVisible();
  const { at = 0, phase } = news ?? {};
  const id = reading?.id;
  useEffect(() => {
    if (!id || !visible || phase !== "still") return;
    const timer = setTimeout(() => markSeen(id), openedAt > at ? 0 : READ_MS);
    return () => clearTimeout(timer);
  }, [id, visible, phase, at, openedAt]);
}

/**
 * The server fetched `inbox`; this only applies live patches newer than it. Everything on screen,
 * counts included, then comes from the one list of items (src/lib/workbench.ts).
 */
function Loaded({ inbox, oauth }: { inbox: Inbox; oauth: boolean }) {
  // Not before the new inbox is in: connecting tells the Hub what we have, and it answers with what we missed since.
  useLiveConnection(!inbox.outdated, inbox.fetchedAt);
  const { items: patches, alerts: alertPatches, branches: branchPatches } = useLive();
  const security: Loaded<SecurityReport> = loaded(useSecurity());
  const branches: Loaded<BranchReport> = loaded(useBranches());
  const activity: Loaded<Activity> = loaded(useActivity());
  const filters = useFilters();
  const page = usePage();
  const empty = useNothingOpen();
  const marks = useMarks();
  const now = useNow();
  const botsPreference = botsOpen.useValue();
  const picked = selection.useValue();
  const wide = useWide();
  const low = useLowBudgets();

  // ---------- The items ----------
  const at = Date.parse(inbox.fetchedAt);
  const section = <T extends PullRequest | Issue>(s: InboxSection) => overlayItems(s, inbox[s].items as T[], patches, at);
  const ownRepos = overlayRepos(inbox.repos, branchPatches, at);
  const lists = {
    review: section<PullRequest>("review"),
    mine: section<PullRequest>("mine"),
    incoming: section<PullRequest>("incoming"),
    assigned: section<Issue>("assigned"),
    untriaged: section<Issue>("untriaged"),
  };
  const alerts =
    security.state === "ok"
      ? overlayAlerts(security.data.alerts, alertPatches, Date.parse(security.data.changedAt ?? security.data.scannedAt))
      : undefined;
  const items = workItems(
    {
      viewer: inbox.viewer.login,
      review: lists.review.items,
      mine: lists.mine.items,
      incoming: lists.incoming.items,
      assigned: lists.assigned.items,
      untriaged: lists.untriaged.items,
      alerts: alerts?.items ?? [],
      branches: branches.state === "ok" ? branches.data.branches : [],
      events: activity.state === "ok" ? activity.data.events : [],
    },
    marks,
    now,
  );

  // ---------- What's shown ----------
  const facets = facetsOf(items, filters);
  const news = useNews();
  const cleared = [...news.values()].filter((n) => n.kind === "cleared" && matches(n.item, filters));
  const leaving = new Set(cleared.map((n) => n.item.id));
  const groups = groupItems(withCleared(facets.visible, cleared));
  // Folding away the only thing there is would leave an empty box.
  const bots = botsPreference || facets.visible.every((i) => i.bot && i.queue === "incoming");
  // A search or a queue of its own shows all it found.
  const foldedNow = folded.useValue();
  const shut = new Set(filters.queue || filters.q ? [] : groups.map((g) => g.queue).filter((q) => foldedNow.includes(`group ${q}`)));
  const selectable = groups.flatMap((g) =>
    shut.has(g.queue) ? [] : g.sections.flatMap((s) => (s.fold && !bots ? [] : s.items.filter((i) => !leaving.has(i.id)))),
  );
  const view = filterHref(filters);
  const found = selectable.findIndex((i) => i.id === picked.id);
  const index = found !== -1 ? found : picked.view === view ? Math.min(picked.index, selectable.length - 1) : 0;
  // Nothing is selected on a page, so the keys can't act on something you don't see.
  const active = page || empty || picked.closed ? undefined : selectable.at(index === -1 ? 0 : index);

  // Not kept for when you're back: a list that isn't there would look like a mistake.
  const place = page ?? (empty ? "" : view);
  useEffect(() => widened.set(null), [place]);
  const full = widened.useValue() === place && active !== undefined;

  const select = (id: string) =>
    openItem({
      id,
      index: Math.max(
        0,
        selectable.findIndex((i) => i.id === id),
      ),
      view,
    });
  const byId = new Map(items.map((i) => [i.id, i]));
  const reveal = (id: string) =>
    requestAnimationFrame(() => {
      const row = document.getElementById(rowId(id));
      // Its group may be unfolding just now: only where that ends can the row be scrolled to.
      row
        ?.closest("[data-fold]")
        ?.getAnimations()
        .forEach((a) => a.finish());
      row?.scrollIntoView({ block: "nearest" });
      row?.querySelector<HTMLElement>("[data-row-link]")?.focus({ preventScroll: true });
    });
  const workbench: WorkbenchValue = {
    viewer: inbox.viewer.login,
    items: byId,
    active,
    open: (id) => {
      select(id);
      if (!wide) overlay.set("inspector");
    },
    wide: full,
    widen: (on) => {
      widened.set(on ? place : null);
      // The list lost its place while it was away.
      if (!on && active) requestAnimationFrame(() => document.getElementById(rowId(active.id))?.scrollIntoView({ block: "nearest" }));
    },
    close: () => {
      if (!active) return;
      widened.set(null);
      selection.set({ id: active.id, index: Math.max(0, index), view, closed: true });
      // Off the row, which would still look picked. The arrow keys work from here.
      requestAnimationFrame(() => document.getElementById("stream")?.focus({ preventScroll: true }));
    },
    jump: (id) => {
      const item = byId.get(id);
      if (!item) return;
      const to = matches(item, filters) ? filters : { queue: item.queue };
      if (item.bot && item.queue === "incoming") botsOpen.set(true);
      setOpen(`group ${item.queue}`, true);
      openItem({ id, index: 0, view: filterHref(to) });
      void navigate(filterHref(to)).then(() => {
        // On small screens you may have come from the open inspector: it now shows this item.
        if (wide) reveal(id);
        else overlay.set("inspector");
      });
    },
  };
  const settled = useSettled(active?.id, 200) === active?.id;
  const over = overlay.useValue();
  useSeen(settled && (wide || over === "inspector") ? active : undefined, picked.id === active?.id ? picked.at : undefined);

  // ---------- Around the list ----------
  const beyond = (s: InboxSection) => Math.max(0, inbox[s].total + lists[s].delta - lists[s].items.length);
  const unfiltered = facetsOf(items, parseFilters(""));
  const repos = rankRepos(items, ownRepos);
  // At least one scanner ran on it, and none failed; one that's switched off has nothing to say.
  const statuses = (r: SecurityReport["repos"][number]) => Object.values(r.scanners).map((s) => s.status);
  const checked = new Set(
    security.state === "ok"
      ? security.data.repos
          .filter((r) => statuses(r).includes("ok") && statuses(r).every((s) => s === "ok" || s === "disabled"))
          .map((r) => r.repo)
      : [],
  );
  const own = new Map(ownRepos?.map((r) => [r.repo, r]));
  const health = new Map(
    repos.map((repo) => [
      repo,
      repoHealth(
        items.filter((i) => i.repo === repo),
        own.get(repo)?.branch,
        checked.has(repo),
      ),
    ]),
  );
  const unlisted = new Map([...own].map(([repo, { unlisted: u }]) => [repo, u.prs + u.issues]));

  // ---------- What's news ----------
  useVisible(); // Coming back to the tab is when what you missed plays.
  const errored = new Set(
    security.state === "ok"
      ? security.data.repos.flatMap((r) =>
          Object.entries(r.scanners).flatMap(([source, s]) =>
            s.status === "ok" || s.status === "disabled" ? [] : [`${r.repo} ${source}`],
          ),
        )
      : [],
  );
  const capped = new Set((Object.keys(SECTION_OF) as InboxSection[]).flatMap((s) => (beyond(s) > 0 ? SECTION_OF[s].queues : [])));
  const ready = new Set<WorkItem["kind"]>([
    ...(inbox.outdated ? [] : (["pr", "issue"] as const)),
    ...(security.state === "ok" ? (["alert"] as const) : []),
    ...(branches.state === "ok" && !branches.data.outdated ? (["branch"] as const) : []),
    ...(activity.state === "ok" ? (["event"] as const) : []),
  ]);
  // Before the browser paints: a changed row never flashes its new state before the old one is struck out.
  useLayoutEffect(() => {
    observe({ items, ready, capped, unread: (i) => i.kind === "alert" && errored.has(`${i.repo} ${i.alert.source}`) }, (i) =>
      matches(i, filters),
    );
  });

  // The overall score, once every part of it is in: a missing part would read as an improvement.
  const scanners = security.state === "ok" ? security.data.repos.flatMap(statuses) : [];
  const allIn =
    !inbox.stale &&
    !inbox.outdated &&
    security.state === "ok" &&
    !scanners.includes("error") &&
    branches.state === "ok" &&
    !branches.data.stale &&
    !branches.data.outdated;
  const score = allIn
    ? scoreOf(items, ownRepos, { review: beyond("review"), incoming: beyond("incoming"), assigned: beyond("assigned") }, now)
    : undefined;
  const line = useScoreLine(score, now);

  // Set while the alerts may not be the whole picture: no all-clear then.
  const securityWarning = securityNotice(security, filters.repo, oauth);
  const aboutAlerts = !filters.queue || filters.queue === "emergency" || filters.queue === "alerts";
  const show = (...queues: QueueId[]) => !filters.queue || queues.includes(filters.queue);
  const warnings: Warning[] = [
    ...(inbox.stale ? [{ key: "inbox", text: <StaleNotice error={inbox.stale} fetchedAt={inbox.fetchedAt} /> }] : []),
    ...(branches.state === "ok" && branches.data.stale
      ? [
          {
            key: "branches",
            text: (
              <p title={branches.data.stale.message}>
                {!inbox.stale &&
                  (quotaBackAt(branches.data.stale)
                    ? `GitHub's request limit is used up until ${quotaBackAt(branches.data.stale)}. `
                    : "GitHub didn't answer. ")}
                Stale branches are from {ago(branches.data.fetchedAt)}.
              </p>
            ),
          },
        ]
      : []),
    // Once it's spent, the lines above say so.
    ...low
      .filter(({ name }) => name !== "GraphQL" || !inbox.stale?.resetAt)
      .map(({ name, budget }) => ({
        key: name,
        text: (
          <p>
            GitHub's {name} quota is running low: {budget.remaining.toLocaleString()} of {budget.limit.toLocaleString()} left until{" "}
            {new Date(budget.resetAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Live updates may pause.
          </p>
        ),
      })),
  ];
  const notices = (
    <>
      {aboutAlerts && securityWarning && (
        <Notice title={security.state === "failed" ? "Security alerts" : undefined}>{securityWarning}</Notice>
      )}
      {branches.state === "failed" && show("hygiene") && (
        <Notice title="Branches">
          <ErrorCard error={branches.error} compact oauth={oauth} onRetry={branches.retry} />
        </Notice>
      )}
      {filters.queue === "activity" && activity.state === "failed" && (
        <Notice title="Stars and followers">
          <ErrorCard error={activity.error} compact oauth={oauth} onRetry={activity.retry} />
        </Notice>
      )}
      {filters.queue === "activity" && activity.state === "ok" && activity.data.warning && (
        <Notice>
          <p role="status" className="text-sm break-words text-amber">
            Partly missing: {activity.data.warning}
          </p>
        </Notice>
      )}
    </>
  );
  const loading = { hygiene: branches, activity, emergency: security, alerts: security } as Partial<Record<QueueId, Loaded<unknown>>>;
  const complete =
    !inbox.stale &&
    !inbox.outdated &&
    (!filters.queue || loading[filters.queue] === undefined || loading[filters.queue]!.state === "ok") &&
    (!aboutAlerts || !securityWarning) &&
    (filters.queue !== undefined || branches.state === "ok");

  const unchecked = new Set<QueueId>([
    ...(securityWarning ? (["emergency", "alerts"] as const) : []),
    ...(branches.state === "ok" ? [] : (["hygiene"] as const)),
    ...(activity.state === "ok" ? [] : (["activity"] as const)),
  ]);

  // With a repo filter only what was fetched can be counted; the repo's own remainder says the rest.
  const more = filters.repo ? (
    <Unlisted repo={filters.repo} open={own.get(filters.repo)?.unlisted} />
  ) : (
    (Object.keys(SECTION_OF) as InboxSection[])
      .filter((s) => show(...SECTION_OF[s].queues) && inbox[s].total + lists[s].delta > lists[s].items.length)
      .map((s) => (
        <OnGitHub
          key={s}
          href={`https://github.com/${s === "assigned" || s === "untriaged" ? "issues" : "pulls"}?q=${encodeURIComponent(inbox.queries[s])}`}
        >
          Holds the latest {lists[s].items.length} of {inbox[s].total + lists[s].delta} {SECTION_OF[s].what}. See all on GitHub
        </OnGitHub>
      ))
  );
  const notes =
    aboutAlerts && filters.queue && security.state === "ok" ? (
      <SecurityCoverage report={security.data} repo={filters.repo} />
    ) : filters.queue === "hygiene" && branches.state === "ok" ? (
      <BranchesNote data={branches.data} />
    ) : filters.queue === "activity" && activity.state === "ok" ? (
      <ActivityNote data={activity.data} />
    ) : undefined;

  const step = (delta: 1 | -1) => {
    // With nothing open, the first press goes back to where you were.
    const next = selectable[Math.min(Math.max(picked.closed ? index : index + delta, 0), selectable.length - 1)];
    // The first press lands on the item that's already open, unless you're on it.
    if (!next) return;
    openInbox();
    select(next.id);
    reveal(next.id);
  };
  return (
    <WorkbenchContext value={workbench}>
      <Shell
        header={<Header query={page ? undefined : filters.q} health={line.at(-1)?.value} warnings={warnings} />}
        rail={
          <Rail
            filters={filters}
            facets={facets}
            repos={repos}
            health={health}
            unlisted={unlisted}
            unchecked={unchecked}
            page={page}
            empty={empty}
            unfiltered={unfiltered}
            onPick={() => {
              selection.set((s) => ({ ...s, closed: false }));
              widened.set(null);
            }}
          />
        }
        stream={
          page === CHANGES ? (
            <Changes oauth={oauth} />
          ) : page ? (
            <Health line={line} gains={score && gainsOf(score, items, ownRepos, now)} partial={scanners.includes("forbidden")} now={now} />
          ) : empty ? (
            <NothingOpen health={line.at(-1)?.value} waiting={unfiltered.visible} />
          ) : (
            <Stream
              filters={filters}
              facets={facets}
              groups={groups}
              bots={bots}
              shut={shut}
              complete={complete}
              notices={notices}
              notes={notes}
              more={more}
              leaving={leaving}
            />
          )
        }
        inspector={page || empty ? undefined : <Inspector settled={settled} />}
        full={full}
      />
      <CommandBar filters={filters} repos={repos} />
      <Shortcuts step={page ? undefined : step} />
      <ActionDialog />
      <Toasts />
      <Tour health={line.at(-1)?.value} />
    </WorkbenchContext>
  );
}

const Notice = ({ title, children }: { title?: string; children: ReactNode }) => (
  <div className="py-3 pr-5 pl-6">
    {title && <h2 className="mb-1 text-xs text-muted-foreground">{title}</h2>}
    {children}
  </div>
);

/** Open items on a repo that no list here holds: Dependabot's older pull requests, mostly. */
function Unlisted({ repo, open }: { repo: string; open?: { prs: number; issues: number } }) {
  const link = (n: number, one: string, path: string) =>
    n > 0 && (
      <OnGitHub href={`https://github.com/${repo}/${path}`}>
        {n} more {one}
        {n > 1 && "s"} on GitHub
      </OnGitHub>
    );
  return (
    <>
      {link(open?.prs ?? 0, "pull request", "pulls")}
      {link(open?.issues ?? 0, "issue", "issues")}
    </>
  );
}

function BranchesNote({ data: { repos, fetchedAt, truncated, outdated } }: { data: BranchReport }) {
  return (
    <>
      <p>
        Branches whose pull request was merged or closed, or with no pull request and no commits for {STALE_DAYS}+ days. {repos}{" "}
        {repos === 1 ? "repo" : "repos"} checked {ago(fetchedAt)}.{outdated && " Updating."}
      </p>
      {truncated.length > 0 && <p>Only the first 100 branches were checked for {truncated.join(", ")}.</p>}
    </>
  );
}

function ActivityNote({ data }: { data: Activity }) {
  return (
    <>
      <p>GitHub keeps no date for watches (or some follows): "first seen" is when this dashboard noticed them.</p>
      <p>
        {data.stars.toLocaleString()} {data.stars === 1 ? "star" : "stars"}, {data.watchers.toLocaleString()}{" "}
        {data.watchers === 1 ? "watcher" : "watchers"} and {data.followers.toLocaleString()}{" "}
        {data.followers === 1 ? "follower" : "followers"} in all.
      </p>
      {data.starsSince && (
        <p>
          GitHub doesn't let the App list who starred your repos, so stars show as they arrive, since{" "}
          {new Date(data.starsSince).toLocaleDateString()}.
        </p>
      )}
    </>
  );
}
