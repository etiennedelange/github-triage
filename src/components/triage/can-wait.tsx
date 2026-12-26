import { ChevronDown, TriangleAlert } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useActivity } from "@/client/api";
import type { Board } from "@/lib/board";
import type { Activity } from "@/lib/github/activity";
import type { BranchReport } from "@/lib/github/branches";
import type { SecurityReport } from "@/lib/github/security";
import { ago, STALE_DAYS } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { FxNumber } from "./refresh-fx";
import { ActivityRow, AlertRow, BranchRow, IssueRow, PrRow, TONE } from "./rows";
import { SecurityCoverage } from "./security-notes";
import { loaded, MoreOnGitHub, type Loaded, type More, type RowNews } from "./shared";
import { ErrorCard } from "./states";

/** Everything that isn't your next step, one line per list until you open it. */
export function CanWait({
  later,
  more,
  security,
  branches,
  repo,
  oauth,
  news,
}: {
  later: Board["later"];
  more: More;
  security: Loaded<SecurityReport>;
  branches: Loaded<BranchReport>;
  repo?: string;
  oauth: boolean;
  news: RowNews;
}) {
  const activity = loaded(useActivity());
  // A repo filter keeps that repo's stars and watchers; follows aren't about any repo.
  const events = activity.state === "ok" ? activity.data.events.filter((e) => !repo || (e.kind !== "follow" && e.repo === repo)) : [];
  return (
    <div>
      <h2 className="mb-2 text-lg font-semibold">Can wait</h2>
      <List
        id="untriaged"
        title="New issues, nobody assigned"
        count={more.untriaged?.total ?? later.untriaged.length}
        footer={more.untriaged && <MoreOnGitHub more={more.untriaged} what="unassigned issues" />}
      >
        {later.untriaged.map((i) => (
          <IssueRow key={news.key(i.url)} live={news.isNew(i.url)} issue={i} />
        ))}
      </List>
      <List
        id="incoming"
        title="Other people's pull requests"
        count={later.incoming.length}
        atLeast={!!more.incoming}
        footer={more.incoming && <MoreOnGitHub more={more.incoming} what="incoming pull requests" />}
      >
        {later.incoming.map((pr) => (
          <PrRow key={news.key(pr.url)} live={news.isNew(pr.url)} pr={pr} perspective="reviewer" />
        ))}
      </List>
      <List id="waiting" title="Your pull requests in review" count={later.waiting.length} atLeast={!!more.mine}>
        {later.waiting.map((pr) => (
          <PrRow key={news.key(pr.url)} live={news.isNew(pr.url)} pr={pr} perspective="author" />
        ))}
      </List>
      <List id="drafts" title="Your drafts" count={later.drafts.length} atLeast={!!more.mine}>
        {later.drafts.map((pr) => (
          <PrRow key={news.key(pr.url)} live={news.isNew(pr.url)} pr={pr} perspective="author" />
        ))}
      </List>
      {/* A scan that hasn't answered is explained in the Secure group, where it matters most. */}
      <List
        id="alerts"
        title="Lower alerts"
        count={later.alerts.length}
        status={security.state === "pending" ? "…" : security.state === "failed" ? "Not checked" : undefined}
        footer={security.state === "ok" && <SecurityCoverage report={security.data} repo={repo} />}
      >
        {later.alerts.map((a) => (
          <AlertRow key={news.key(a.url)} live={news.isNew(a.url)} alert={a} />
        ))}
      </List>
      <List
        id="branches"
        title="Branches to clean up"
        count={later.branches.length}
        {...unloaded(branches, oauth)}
        footer={branches.state === "ok" && <BranchesNote data={branches.data} />}
      >
        {later.branches.map((b) => (
          <BranchRow key={`${b.repo}:${b.name}`} branch={b} />
        ))}
      </List>
      <List
        id="activity"
        title="Stars and followers"
        count={events.length}
        {...unloaded(activity, oauth)}
        footer={
          activity.state === "ok" && (
            <ActivityNote data={activity.data} firstSeen={events.some((e) => e.kind === "watch" || (e.kind === "follow" && !e.exact))} />
          )
        }
      >
        {events.map((e) => (
          <ActivityRow key={`${e.kind}:${e.user.login}:${e.kind === "follow" ? "" : e.repo}`} event={e} />
        ))}
      </List>
    </div>
  );
}

/** What a list shows in place of a count while it has nothing to count. */
function unloaded(list: Loaded<unknown>, oauth: boolean): { status?: string; problem?: ReactNode } {
  if (list.state === "pending") return { status: "…" };
  if (list.state === "failed") {
    return { status: "Couldn't load", problem: <ErrorCard error={list.error} compact oauth={oauth} onRetry={list.retry} /> };
  }
  return {};
}

function List({
  id,
  title,
  count,
  atLeast,
  status,
  problem,
  footer,
  children,
}: {
  id: string;
  title: string;
  count: number;
  atLeast?: boolean;
  status?: string;
  problem?: ReactNode;
  footer?: ReactNode;
  children: ReactNode[];
}) {
  const [open, setOpen] = useState(false);
  // An empty list with nothing to explain isn't worth a line.
  if (!count && !status && !footer) return null;
  return (
    <section id={id} data-fx-panel data-fx-sig={`${count}${status ?? ""}`} aria-labelledby={`${id}-title`} className="scroll-mt-4 border-t">
      <h3 id={`${id}-title`}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 w-full cursor-pointer items-center gap-3 text-left text-sm font-normal tracking-normal hover:underline"
        >
          <span className="flex-1">{title}</span>
          <span className={cn("text-muted-foreground tabular-nums", problem && "text-destructive")}>
            {status ?? (
              <>
                <FxNumber value={count} />
                {atLeast && "+"}
              </>
            )}
          </span>
          <ChevronDown
            aria-hidden
            className={cn("size-4 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
          />
        </button>
      </h3>
      {open && (
        <>
          {problem && <div className="pb-3">{problem}</div>}
          {children.length > 0 && <ul className="pb-2">{children}</ul>}
          {footer && <footer className="space-y-1 pb-3 text-xs text-muted-foreground">{footer}</footer>}
        </>
      )}
    </section>
  );
}

function BranchesNote({ data: { repos, fetchedAt, truncated, stale, outdated } }: { data: BranchReport }) {
  return (
    <>
      <p>
        Branches whose pull request was merged or closed, or with no pull request and no commits for {STALE_DAYS}+ days. {repos}{" "}
        {repos === 1 ? "repo" : "repos"} checked {ago(fetchedAt)}.{outdated && " Updating."}
      </p>
      {stale && <p role="status">GitHub didn't answer just now, so this list may be out of date. It tries again every minute.</p>}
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
      {data.warning && (
        <p role="status" className={cn("flex items-start gap-1 rounded-md px-1.5 py-1 break-words", TONE.warning)}>
          <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
          <span className="min-w-0">Partly missing: {data.warning}</span>
        </p>
      )}
    </>
  );
}
