import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AppLink, boardHref } from "@/client/url";
import { ACTIONS, allTasks, NONE_UNLISTED, type Action, type Board, type RepoLoad, type Task } from "@/lib/board";
import type { BranchReport } from "@/lib/github/branches";
import type { SecurityReport } from "@/lib/github/security";
import { cn } from "@/lib/utils";

import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { CanWait } from "./can-wait";
import { FxText } from "./refresh-fx";
import { Age, CHECKS, Comments, DiffStat, Labels, SOURCE, TEXT } from "./rows";
import { ACTION_LABEL, MoreOnGitHub, Unlisted, type Loaded, type More, type RowNews } from "./shared";

/** What to do next, in order, with everything that can wait beside it. */
export function Todo({
  headline,
  board,
  loads,
  more,
  notice,
  security,
  branches,
  repo,
  oauth,
  news,
}: {
  headline: ReactNode;
  board: Board;
  loads: RepoLoad[];
  more: More;
  /** Why the alerts may not be complete; shown with them. */
  notice: ReactNode;
  security: Loaded<SecurityReport>;
  branches: Loaded<BranchReport>;
  repo?: string;
  oauth: boolean;
  news: RowNews;
}) {
  // Kept here, not in the row: a live update remounts its row to replay the glow.
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map());
  const first: Task | undefined = allTasks(board)[0];
  const load = loads.find((l) => l.repo === repo);
  const groups = ACTIONS.filter((a) => board.now[a].length > 0 || (a === "secure" && notice));

  return (
    <div className="flex flex-col gap-x-14 gap-y-10 lg:flex-row lg:items-start">
      <div className="min-w-0 flex-1">
        {headline}
        <p className="mt-2.5 text-base text-pretty text-muted-foreground sm:text-lg">
          {first ? (
            <>
              Start with{" "}
              <a href={first.url} target="_blank" rel="noreferrer" className="text-foreground underline-offset-4 hover:underline">
                {first.title}
              </a>
              {!repo && <> in {first.repo}</>}.
            </>
          ) : (
            "Anything open can wait."
          )}
        </p>
        {groups.map((action) => (
          <Group key={action} action={action} note={action === "secure" ? notice : undefined}>
            {board.now[action].map((task) => {
              const open = toggled.get(task.url) ?? task === first;
              return (
                <TaskRow
                  key={news.key(task.url)}
                  task={task}
                  action={action}
                  live={news.isNew(task.url)}
                  open={open}
                  onToggle={() => setToggled(new Map(toggled).set(task.url, !open))}
                />
              );
            })}
          </Group>
        ))}
        <div className="mt-6 space-y-1 text-sm">
          <MoreOnGitHub more={more.review} what="review requests" />
          <MoreOnGitHub more={more.mine} what="your pull requests" />
          <MoreOnGitHub more={more.assigned} what="issues assigned to you" />
          {load && (
            <div className="space-y-1 text-muted-foreground">
              <Unlisted repo={load.repo} unlisted={load.unlisted} />
            </div>
          )}
        </div>
      </div>
      <div className="min-w-0 space-y-9 lg:w-80 lg:shrink-0">
        <Repos loads={loads} active={repo} />
        <CanWait later={board.later} more={more} security={security} branches={branches} repo={repo} oauth={oauth} news={news} />
      </div>
    </div>
  );
}

function Group({ action, note, children }: { action: Action; note?: ReactNode; children: ReactNode[] }) {
  const { verb, what } = ACTION_LABEL[action];
  return (
    <section
      id={action}
      data-fx-panel
      aria-labelledby={`${action}-title`}
      className="mt-7 grid scroll-mt-4 gap-x-6 gap-y-2 border-t pt-4 sm:grid-cols-[8.5rem_minmax(0,1fr)]"
    >
      <div className="sm:row-span-2">
        <h2 id={`${action}-title`} className="text-2xl leading-tight font-semibold tracking-tight">
          <FxText text={verb} />
        </h2>
        <p className="text-sm text-muted-foreground">{what}</p>
      </div>
      {children.length > 0 && <ul className="-mx-3 min-w-0 sm:mx-0">{children}</ul>}
      {note && <div className="sm:col-start-2 sm:px-3">{note}</div>}
    </section>
  );
}

function TaskRow({
  task,
  action,
  live,
  open,
  onToggle,
}: {
  task: Task;
  action: Action;
  live: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <li data-live={live || undefined} className="group/row rounded-lg transition-colors hover:bg-card">
      <div className="flex items-center gap-x-3 py-1.5 pr-1 pl-3">
        <div className="min-w-0 flex-1">
          <a
            href={task.url}
            target="_blank"
            rel="noreferrer"
            data-row-link
            className="-my-0.5 line-clamp-2 py-0.5 text-base leading-snug font-medium break-words hover:underline focus-visible:outline-offset-0"
          >
            {task.title}
          </a>
          <div className="flex flex-wrap items-center gap-x-3.5 text-sm text-muted-foreground">
            <span className={cn("font-medium", TEXT[task.tone])}>{task.reason}</span>
            <span className="min-w-0 break-words">{task.repo}</span>
            {task.kind === "pr" && task.item.claude && <ClaudeStatusPill status={task.item.claude} />}
          </div>
        </div>
        {task.kind === "issue" && <ClaudeAction issue={task.item} />}
        <span className="shrink-0 text-right text-sm text-muted-foreground tabular-nums">
          {task.kind === "alert" ? <Age iso={task.item.createdAt} verb="opened" flagStale={false} /> : <Age iso={task.item.updatedAt} />}
        </span>
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Details for ${task.title}`}
          onClick={onToggle}
          className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ChevronDown aria-hidden className={cn("size-4 transition-transform motion-reduce:transition-none", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 pb-3 text-sm text-muted-foreground">
          <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-3 gap-y-1">
            <Details task={task} />
          </div>
          <a
            href={task.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 shrink-0 items-center rounded-lg bg-foreground px-3.5 font-medium text-background hover:bg-foreground/90"
          >
            {action === "review" ? "Start review" : CTA[task.kind]}
          </a>
        </div>
      )}
    </li>
  );
}

const CTA: Record<Task["kind"], string> = { alert: "Open alert", pr: "Open pull request", issue: "Open issue" };

function Details({ task }: { task: Task }) {
  if (task.kind === "alert") {
    const { source, detail } = task.item;
    return (
      <>
        <span>Found by {source === "dependabot" ? "Dependabot" : SOURCE[source].label.toLowerCase()}</span>
        {detail && <span className="min-w-0 font-mono text-xs break-all">{detail}</span>}
        {source === "secret-scanning" && <span>The secret works until you revoke it.</span>}
      </>
    );
  }
  const { item } = task;
  return (
    <>
      <span>#{item.number}</span>
      <span>by {item.author}</span>
      {item.kind === "pr" && CHECKS[item.checks] && <span>{CHECKS[item.checks]?.label}</span>}
      {item.kind === "pr" && item.conflicting && <span>Has merge conflicts</span>}
      {item.kind === "pr" && <DiffStat pr={item} />}
      {item.comments > 0 && <Comments item={item} />}
      <Labels labels={item.labels} />
    </>
  );
}

// ---------- Repos ----------

/** Before "Show all": enough to see where the work is, and the lists below stay near. */
const REPOS_SHOWN = 12;
/** Squares per repo before the rest becomes a number. */
const SQUARES = 30;

/** One square per open item, so you see where the work is; each repo filters the board. */
function Repos({ loads, active }: { loads: RepoLoad[]; active?: string }) {
  const [all, setAll] = useState(false);
  const top = all ? loads : loads.slice(0, REPOS_SHOWN);
  // The filtered repo is always listed, so there's a way back out of it.
  const shown =
    active && !top.some((l) => l.repo === active)
      ? [loads.find((l) => l.repo === active) ?? { repo: active, now: 0, later: 0, unlisted: NONE_UNLISTED }, ...top]
      : top;
  if (shown.length < 2 && !active) return null;
  const square = "size-3.5 rounded-[3px]";
  return (
    <nav aria-label="Filter by repository">
      <h2 className="text-lg font-semibold">Across your repos</h2>
      <p className="mt-0.5 mb-1.5 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-[2px] bg-foreground" /> Needs you
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-[2px] border-[1.5px] border-muted-foreground" /> Can wait
        </span>
      </p>
      {shown.map(({ repo, now, later, unlisted }) => {
        const filled = Math.min(now, SQUARES);
        const outlined = Math.min(later, SQUARES - filled);
        const onGitHub = unlisted.prs + unlisted.issues;
        const rest = now + later + onGitHub - filled - outlined;
        return (
          <AppLink
            key={repo}
            href={active === repo ? "/" : boardHref({ repo })}
            aria-current={active === repo ? "true" : undefined}
            aria-label={`${repo}: ${now} ${now === 1 ? "needs" : "need"} you, ${later} can wait${onGitHub ? `, ${onGitHub} more on GitHub` : ""}`}
            className={cn(
              "-mx-2.5 block rounded-lg px-2.5 py-2 transition-colors hover:bg-card",
              active === repo && "bg-muted hover:bg-muted",
            )}
          >
            <span className="block truncate text-sm font-medium">{repo}</span>
            <span aria-hidden className="mt-1.5 flex flex-wrap items-center gap-1">
              {Array.from({ length: filled }, (_, i) => (
                <span key={`n${i}`} className={cn(square, "bg-foreground")} />
              ))}
              {Array.from({ length: outlined }, (_, i) => (
                <span key={`l${i}`} className={cn(square, "border-[1.5px] border-muted-foreground")} />
              ))}
              {(rest > 0 || filled + outlined === 0) && (
                <span className="text-xs text-muted-foreground">
                  {filled + outlined ? `+${rest}` : rest ? `${rest} open` : "Nothing open"}
                </span>
              )}
            </span>
          </AppLink>
        );
      })}
      {loads.length > REPOS_SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-1 mr-4 inline-flex h-9 cursor-pointer items-center text-sm font-medium text-primary hover:underline"
        >
          {all ? "Show fewer" : `List all ${loads.length} repos`}
        </button>
      )}
      {active && (
        <AppLink href="/" className="mt-1 inline-flex h-9 items-center text-sm font-medium text-primary hover:underline">
          Clear filter
        </AppLink>
      )}
    </nav>
  );
}
