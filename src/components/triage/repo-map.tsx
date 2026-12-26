import type { ReactNode } from "react";

import { AppLink, boardHref } from "@/client/url";
import { allTasks, filterBoard, isQuiet, laterItems, type Board, type RepoHealth, type RepoLoad } from "@/lib/board";

import { HealthDot } from "./overview";
import { LaterRow, TaskRow } from "./rows";
import { Unlisted, type RowNews } from "./shared";

/** Rows per repo before the rest becomes a link to the repo's own list. */
const PER_REPO = 6;

/** The same items as To do, a block per repo, packed into columns: busiest repo first. */
export function RepoMap({
  board,
  loads,
  health,
  notice,
  news,
}: {
  board: Board;
  loads: RepoLoad[];
  health: Map<string, RepoHealth>;
  notice: ReactNode;
  news: RowNews;
}) {
  // Repos with nothing open share a line instead, unless you picked one.
  const quiet = loads.length > 1 ? loads.filter((l) => isQuiet(l) && health.get(l.repo)?.state !== "bad") : [];
  const busy = loads.filter((l) => !quiet.includes(l));
  return (
    <>
      {notice && <div className="max-w-2xl">{notice}</div>}
      {busy.length === 0 && <p className="text-muted-foreground">No open items on your repos.</p>}
      <div className="gap-x-10 lg:columns-2 2xl:columns-3">
        {busy.map((load) => (
          <RepoBlock key={load.repo} load={load} health={health.get(load.repo)} board={filterBoard(board, load.repo)} news={news} />
        ))}
      </div>
      {quiet.length > 0 && (
        <section
          aria-labelledby="quiet-title"
          className="flex flex-wrap items-baseline gap-x-4 border-t pt-2 text-sm text-muted-foreground"
        >
          <h2 id="quiet-title" className="font-semibold text-foreground">
            Nothing open
          </h2>
          {quiet.map(({ repo }) => (
            <a
              key={repo}
              href={`https://github.com/${repo}`}
              target="_blank"
              rel="noreferrer"
              title={health.get(repo)?.words}
              className="inline-flex items-center gap-1.5 py-1 hover:underline"
            >
              {health.get(repo) && <HealthDot health={health.get(repo)!} />}
              {repo.split("/")[1]}
            </a>
          ))}
        </section>
      )}
    </>
  );
}

function RepoBlock({
  load: { repo, now, unlisted },
  health,
  board,
  news,
}: {
  load: RepoLoad;
  health?: RepoHealth;
  board: Board;
  news: RowNews;
}) {
  const [owner, name] = repo.split("/");
  const tasks = allTasks(board);
  const later = laterItems(board);
  const shownLater = later.slice(0, Math.max(0, PER_REPO - tasks.length));
  const shownTasks = tasks.slice(0, PER_REPO);
  const hidden = tasks.length + later.length - shownTasks.length - shownLater.length;
  const branches = board.later.branches.length;
  const rest = hidden > 0 || branches > 0 || unlisted.prs > 0 || unlisted.issues > 0;
  return (
    <section id={`repo-${owner}-${name}`} data-fx-panel aria-label={repo} className="mb-3.5 break-inside-avoid border-t pt-1.5">
      <h2 className="flex min-h-8 items-center gap-x-2 text-sm">
        {health && <HealthDot health={health} />}
        <AppLink
          href={boardHref({ repo })}
          title={`Show only ${repo}`}
          className="min-w-0 truncate text-base font-semibold hover:underline"
        >
          {name}
        </AppLink>
        <span className="truncate text-xs text-muted-foreground">{owner}</span>
        {health && <span className="truncate text-xs font-normal text-muted-foreground">{health.words}</span>}
        {now > 0 && <span className="ml-auto shrink-0 text-xs font-medium">{now === 1 ? "1 needs you" : `${now} need you`}</span>}
      </h2>
      {shownTasks.length + shownLater.length > 0 && (
        <ul>
          {shownTasks.map((t) => (
            <TaskRow key={news.key(t.url)} task={t} showRepo={false} live={news.isNew(t.url)} />
          ))}
          {shownLater.map((i) => (
            <LaterRow key={news.key(i.url)} item={i} showRepo={false} live={news.isNew(i.url)} />
          ))}
        </ul>
      )}
      {rest && (
        <footer className="flex flex-wrap gap-x-4 py-1 text-xs text-muted-foreground">
          {hidden > 0 && (
            <AppLink href={boardHref({ repo })} className="underline underline-offset-4 hover:text-foreground">
              {hidden} more here
            </AppLink>
          )}
          {branches > 0 && (
            <AppLink href={boardHref({ repo })} className="underline underline-offset-4 hover:text-foreground">
              {branches} old {branches === 1 ? "branch" : "branches"}
            </AppLink>
          )}
          <Unlisted repo={repo} unlisted={unlisted} />
        </footer>
      )}
    </section>
  );
}
