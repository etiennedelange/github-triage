import type { ReactNode } from "react";

import { useBranches, useSecurity } from "@/client/api";
import type { View } from "@/client/url";
import { allTasks, buildBoard, filterBoard, NONE_UNLISTED, onlyStat, repoHealth, repoLoads, type Stat } from "@/lib/board";
import type { Inbox } from "@/lib/github/inbox";
import type { SecurityReport } from "@/lib/github/security";
import { overlayAlerts, overlayItems } from "@/lib/live";
import type { InboxSection, Issue, PullRequest } from "@/lib/triage";

import { CommandBar } from "./command-bar";
import { useLive, useLiveConnection } from "./live";
import { Overview } from "./overview";
import { RepoFilter } from "./repo-filter";
import { RepoMap } from "./repo-map";
import { ViewerContext } from "./rows";
import { securityNotice } from "./security-notes";
import { loaded, type Loaded, type RowNews, type Truncated } from "./shared";
import { StaleNotice } from "./states";
import { Todo } from "./todo";

/**
 * The board with live updates overlaid: the server fetched `inbox`, and this only applies
 * patches newer than it. Both views show the same items, so switching never refetches.
 */
export function LiveBoard({
  inbox,
  repo,
  view,
  show,
  oauth,
  contextLine,
}: {
  inbox: Inbox;
  repo?: string;
  view: View;
  show?: Stat;
  oauth: boolean;
  contextLine: ReactNode;
}) {
  // Not before the new inbox is in: connecting tells the Hub what we have, and it answers with what we missed since.
  useLiveConnection(!inbox.outdated, inbox.fetchedAt);
  const { items: patches, alerts: alertPatches, returned } = useLive();
  const security: Loaded<SecurityReport> = loaded(useSecurity());
  const branches = loaded(useBranches());
  const at = Date.parse(inbox.fetchedAt);

  const section = <T extends PullRequest | Issue>(s: InboxSection) => overlayItems(s, inbox[s].items as T[], patches, at);
  const review = section<PullRequest>("review");
  const mine = section<PullRequest>("mine");
  const incoming = section<PullRequest>("incoming");
  const assigned = section<Issue>("assigned");
  const untriaged = section<Issue>("untriaged");
  const alerts =
    security.state === "ok" ? overlayAlerts(security.data.alerts, alertPatches, Date.parse(security.data.scannedAt)) : undefined;

  const live = new Map([review, mine, incoming, assigned, untriaged, alerts].flatMap((o) => (o ? [...o.live] : [])));
  const news: RowNews = {
    key: (url) => `${url}@${live.get(url) ?? 0}@${returned.get(url) ?? 0}`,
    isNew: (url) => live.has(url) || returned.has(url),
  };

  const truncated = (s: InboxSection, o: { items: unknown[]; delta: number }): Truncated | undefined => {
    const total = inbox[s].total + o.delta;
    // With a repo filter we can only count what we fetched.
    if (repo || total <= o.items.length) return undefined;
    const kind = s === "assigned" || s === "untriaged" ? "issues" : "pulls";
    return { shown: o.items.length, total, href: `https://github.com/${kind}?q=${encodeURIComponent(inbox.queries[s])}` };
  };

  const everything = buildBoard({
    review: review.items,
    mine: mine.items,
    incoming: incoming.items,
    assigned: assigned.items,
    untriaged: untriaged.items,
    alerts: alerts?.items ?? [],
    branches: branches.state === "ok" ? branches.data.branches : [],
  });
  const scoped = filterBoard(everything, repo);
  const board = show ? onlyStat(scoped, show) : scoped;
  const loads = repoLoads(everything, inbox.repos);
  const unlisted = loads.find((l) => l.repo === repo)?.unlisted ?? NONE_UNLISTED;
  const more = {
    review: truncated("review", review),
    mine: truncated("mine", mine),
    assigned: truncated("assigned", assigned),
    incoming: truncated("incoming", incoming),
    untriaged: truncated("untriaged", untriaged),
  };
  // Set while the alerts may not be the whole picture: no all-clear then.
  const notice = securityNotice(security, repo, oauth);
  const load = loads.find((l) => l.repo === repo);

  // At least one scanner ran on it, and none failed; one that's switched off has nothing to say.
  const statuses = (r: SecurityReport["repos"][number]) => Object.values(r.scanners).map((s) => s.status);
  const checked = new Set(
    security.state === "ok"
      ? security.data.repos
          .filter((r) => statuses(r).includes("ok") && statuses(r).every((s) => s === "ok" || s === "disabled"))
          .map((r) => r.repo)
      : [],
  );
  const health = new Map(loads.map((l) => [l.repo, repoHealth(l, everything, checked.has(l.repo))]));
  // Narrowed to one reason, only the repos that have it.
  const mapped = show ? repoLoads(board) : repo ? (load ? [load] : []) : loads;
  const shownNotice = !show || show === "critical" || show === "high" ? notice : null;

  return (
    <ViewerContext value={inbox.viewer.login}>
      <div id="panels" tabIndex={-1} className="scroll-mt-4 space-y-3.5 outline-none">
        {inbox.stale && <StaleNotice error={inbox.stale} fetchedAt={inbox.fetchedAt} />}
        {contextLine}
        <Overview
          board={scoped}
          atLeast={!!(more.review || more.mine || more.assigned || more.incoming || unlisted.prs)}
          complete={!notice && !inbox.stale && !inbox.outdated && !unlisted.prs && !unlisted.issues}
          repo={repo}
          show={show}
          view={view}
        />
        <RepoFilter loads={loads} health={health} active={repo} view={view} />
        {show && !allTasks(board).length && <p className="text-muted-foreground">Nothing left here.</p>}
        {view === "repos" ? (
          <RepoMap board={board} loads={mapped} health={health} notice={shownNotice} news={news} />
        ) : (
          <Todo
            board={board}
            load={load}
            more={more}
            notice={shownNotice}
            onlyNow={!!show}
            security={security}
            branches={branches}
            repo={repo}
            oauth={oauth}
            news={news}
          />
        )}
      </div>
      <CommandBar board={everything} loads={loads} />
    </ViewerContext>
  );
}
