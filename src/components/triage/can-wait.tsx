import { TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import type { Board, LaterItem } from "@/lib/board";
import type { Activity } from "@/lib/github/activity";
import type { BranchReport } from "@/lib/github/branches";
import type { SecurityReport } from "@/lib/github/security";
import { ago, STALE_DAYS, type PullRequest } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { ActivityRow, BranchRow, LaterRow, TONE } from "./rows";
import { ROWS_SHOWN, Section } from "./section";
import { SecurityCoverage } from "./security-notes";
import { MoreOnGitHub, type BoardSection, type Loaded, type More, type RowNews } from "./shared";
import { ErrorCard } from "./states";

/** The lists of everything that isn't your next step, for the board to lay out. Lists with nothing to say are left out. */
export function laterSections({
  later,
  more,
  security,
  branches,
  activity,
  repo,
  oauth,
  news,
}: {
  later: Board["later"];
  more: More;
  security: Loaded<SecurityReport>;
  branches: Loaded<BranchReport>;
  activity: Loaded<Activity>;
  repo?: string;
  oauth: boolean;
  news: RowNews;
}): BoardSection[] {
  // A repo filter keeps that repo's stars and watchers; follows aren't about any repo.
  const events = activity.state === "ok" ? activity.data.events.filter((e) => !repo || (e.kind !== "follow" && e.repo === repo)) : [];
  const rows = (items: LaterItem[], mine?: boolean) =>
    items.map((i) => <LaterRow key={news.key(i.url)} live={news.isNew(i.url)} item={mine ? { ...(i as PullRequest), mine } : i} />);
  const lists: (Omit<ComponentProps<typeof Section>, "later"> & { id: string })[] = [
    {
      id: "untriaged",
      title: "New issues, nobody assigned",
      count: more.untriaged?.total ?? later.untriaged.length,
      notice: more.untriaged && <MoreOnGitHub more={more.untriaged} what="unassigned issues" />,
      children: rows(later.untriaged),
    },
    {
      id: "incoming",
      title: "Other people's pull requests",
      count: later.incoming.length,
      atLeast: !!more.incoming,
      notice: more.incoming && <MoreOnGitHub more={more.incoming} what="incoming pull requests" />,
      children: rows(later.incoming),
    },
    {
      id: "waiting",
      title: "Your pull requests in review",
      count: later.waiting.length,
      atLeast: !!more.mine,
      children: rows(later.waiting, true),
    },
    { id: "drafts", title: "Your drafts", count: later.drafts.length, atLeast: !!more.mine, children: rows(later.drafts, true) },
    {
      // A scan that hasn't answered is explained in the Secure group, where it matters most.
      id: "alerts",
      title: "Lower alerts",
      count: later.alerts.length,
      status: security.state === "pending" ? "…" : security.state === "failed" ? "Not checked" : undefined,
      about: security.state === "ok" && <SecurityCoverage report={security.data} repo={repo} />,
      children: rows(later.alerts),
    },
    {
      id: "branches",
      title: "Branches to clean up",
      count: later.branches.length,
      ...unloaded(branches, oauth),
      about: branches.state === "ok" && <BranchesNote data={branches.data} />,
      notice: branches.state === "ok" && branches.data.stale && (
        <p role="status">GitHub didn't answer just now, so this list may be out of date. It tries again every minute.</p>
      ),
      children: later.branches.map((b) => <BranchRow key={`${b.repo}:${b.name}`} branch={b} />),
    },
    {
      id: "activity",
      title: "Stars and followers",
      count: events.length,
      ...unloaded(activity, oauth),
      about: activity.state === "ok" && (
        <ActivityNote data={activity.data} firstSeen={events.some((e) => e.kind === "watch" || (e.kind === "follow" && !e.exact))} />
      ),
      notice: activity.state === "ok" && activity.data.warning && (
        <p role="status" className={cn("flex items-start gap-1 rounded-md px-1.5 py-1 break-words", TONE.warning)}>
          <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
          <span className="min-w-0">Partly missing: {activity.data.warning}</span>
        </p>
      ),
      children: events.map((e) => <ActivityRow key={`${e.kind}:${e.user.login}:${e.kind === "follow" ? "" : e.repo}`} event={e} />),
    },
  ];
  return lists
    .filter((l) => l.count || l.status || l.notice || (l.about && !repo))
    .map(({ children, ...list }) => ({
      id: list.id,
      later: true,
      rows: Math.min(children.length, ROWS_SHOWN),
      node: (
        <Section key={list.id} {...list} later>
          {children}
        </Section>
      ),
    }));
}

/** What a list shows in place of a count while it has nothing to count. */
function unloaded(list: Loaded<unknown>, oauth: boolean): { status?: string; problem?: ReactNode } {
  if (list.state === "pending") return { status: "…" };
  if (list.state === "failed") {
    return { status: "Couldn't load", problem: <ErrorCard error={list.error} compact oauth={oauth} onRetry={list.retry} /> };
  }
  return {};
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

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

function ActivityNote({ data, firstSeen }: { data: Activity; firstSeen: boolean }) {
  return (
    <>
      <p>
        {plural(data.stars, "star", "stars")} and {plural(data.watchers, "watcher", "watchers")} across your repos,{" "}
        {plural(data.followers, "follower", "followers")}.
      </p>
      {firstSeen && <p>GitHub keeps no date for watches (or some follows): "first seen" is when this dashboard noticed them.</p>}
      {data.starsSince && (
        <p>
          GitHub doesn't let the App list who starred your repos, so stars show as they arrive, since{" "}
          {new Date(data.starsSince).toLocaleDateString()}.
        </p>
      )}
    </>
  );
}
