import type { ReactNode } from "react";

import { useBranches, useSecurity } from "@/client/api";
import type { View } from "@/client/url";
import { allTasks, buildBoard, filterBoard, NONE_UNLISTED, repoLoads } from "@/lib/board";
import type { Inbox } from "@/lib/github/inbox";
import type { SecurityReport } from "@/lib/github/security";
import { overlayAlerts, overlayItems } from "@/lib/live";
import type { InboxSection, Issue, PullRequest } from "@/lib/triage";

import { useLive, useLiveConnection } from "./live";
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
  oauth,
  contextLine,
}: {
  inbox: Inbox;
  repo?: string;
  view: View;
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
  const board = filterBoard(everything, repo);
  const loads = repoLoads(everything, inbox.repos);
  const unlisted = loads.find((l) => l.repo === repo)?.unlisted ?? NONE_UNLISTED;
  const count = allTasks(board).length;
  const more = {
    review: truncated("review", review),
    mine: truncated("mine", mine),
    assigned: truncated("assigned", assigned),
    incoming: truncated("incoming", incoming),
    untriaged: truncated("untriaged", untriaged),
  };
  // Set while the alerts may not be the whole picture: no all-clear then.
  const notice = securityNotice(security, repo, oauth);
  const headline = (
    <Headline
      count={count}
      atLeast={!!(more.review || more.mine || more.assigned || more.incoming || unlisted.prs)}
      repo={repo}
      complete={!notice && !inbox.stale && !inbox.outdated && !unlisted.prs && !unlisted.issues}
    />
  );

  const load = loads.find((l) => l.repo === repo);

  return (
    <ViewerContext value={inbox.viewer.login}>
      <div id="panels" tabIndex={-1} className="scroll-mt-4 space-y-3.5 outline-none">
        {inbox.stale && <StaleNotice error={inbox.stale} fetchedAt={inbox.fetchedAt} />}
        {contextLine}
        {headline}
        <RepoFilter loads={loads} active={repo} view={view} />
        {view === "repos" ? (
          <RepoMap board={board} loads={repo ? (load ? [load] : []) : loads} notice={notice} news={news} />
        ) : (
          <Todo
            board={board}
            load={load}
            more={more}
            notice={notice}
            security={security}
            branches={branches}
            repo={repo}
            oauth={oauth}
            news={news}
          />
        )}
      </div>
    </ViewerContext>
  );
}

/** Never claims the all-clear while the security scan is missing or partial, or the inbox is old. */
function Headline({ count, atLeast, repo, complete }: { count: number; atLeast: boolean; repo?: string; complete: boolean }) {
  const where = repo ? ` in ${repo}` : "";
  const text =
    count === 0
      ? complete
        ? `Nothing needs you${where}`
        : `Nothing needs you so far${where}`
      : `${count}${atLeast ? "+" : ""} ${count === 1 && !atLeast ? "thing needs" : "things need"} you${where}`;
  return <h1 className="text-2xl leading-tight font-semibold tracking-tight break-words">{text}</h1>;
}
