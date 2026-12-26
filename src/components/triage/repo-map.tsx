import type { ReactNode } from "react";

import { AppLink, boardHref } from "@/client/url";
import { ACTIONS, isQuiet, type Board, type RepoLoad, type Task } from "@/lib/board";
import { cn } from "@/lib/utils";

import { TEXT } from "./rows";
import { ACTION_LABEL, Unlisted, type RowNews } from "./shared";

/** Tasks per cell before the rest becomes a link to the repo's own list. */
const PER_CELL = 4;

const LATER: Record<keyof Board["later"], [one: string, many: string]> = {
  untriaged: ["new issue", "new issues"],
  incoming: ["pull request", "pull requests"],
  waiting: ["in review", "in review"],
  drafts: ["draft", "drafts"],
  alerts: ["lower alert", "lower alerts"],
  branches: ["old branch", "old branches"],
};

const cell = "border-t px-1.5 py-3 align-top";

/** The same items as To do, laid out to show where they are: a repo per row, what to do per column. */
export function RepoMap({
  headline,
  board,
  loads,
  notice,
  news,
}: {
  headline: ReactNode;
  board: Board;
  loads: RepoLoad[];
  notice: ReactNode;
  news: RowNews;
}) {
  // Repos with nothing open get a line instead of a row, unless you picked one.
  const quiet = loads.length > 1 ? loads.filter(isQuiet) : [];
  const rows = loads.filter((l) => !quiet.includes(l));
  return (
    <div className="space-y-5">
      {headline}
      {notice && <div className="max-w-2xl">{notice}</div>}
      {rows.length === 0 ? (
        <p className="text-muted-foreground">No open items on your repos.</p>
      ) : (
        // `relative`: the sr-only text inside is absolutely positioned, and must scroll with the table.
        <div data-fx-panel className="relative -mx-4 overflow-x-auto px-4 sm:-mx-8 sm:px-8">
          <table className="w-full min-w-[68rem] table-fixed border-separate border-spacing-0 text-left text-sm">
            <thead>
              <tr className="align-bottom">
                <th scope="col" className="w-[13%] px-1.5 pb-2.5 font-semibold">
                  Repo
                </th>
                {ACTIONS.map((a) => (
                  <th key={a} scope="col" className="px-1.5 pb-2.5 text-xl font-semibold tracking-tight">
                    {ACTION_LABEL[a].verb}
                  </th>
                ))}
                <th scope="col" className="w-[10%] px-1.5 pb-2.5 font-semibold">
                  Can wait
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((load) => (
                <RepoRow key={load.repo} load={load} board={board} news={news} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {quiet.length > 0 && (
        <section aria-labelledby="quiet-title" className="border-t pt-3 text-sm">
          <h2 id="quiet-title" className="font-semibold">
            Nothing open
          </h2>
          <ul className="mt-1 flex flex-wrap gap-x-5 text-muted-foreground">
            {quiet.map(({ repo }) => (
              <li key={repo}>
                <a
                  href={`https://github.com/${repo}`}
                  target="_blank"
                  rel="noreferrer"
                  className="block py-1.5 break-words hover:underline"
                >
                  {repo}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function RepoRow({ load: { repo, now, unlisted }, board, news }: { load: RepoLoad; board: Board; news: RowNews }) {
  const [owner, name] = repo.split("/");
  const later = (Object.keys(LATER) as (keyof typeof LATER)[])
    .map((key) => ({ key, n: board.later[key].filter((i) => i.repo === repo).length }))
    .filter((l) => l.n > 0);
  return (
    <tr>
      <th scope="row" className={cn(cell, "font-normal text-muted-foreground")}>
        <AppLink href={boardHref({ repo })} title={`Show only ${repo}`} className="block break-words hover:underline">
          <span className="block font-semibold text-foreground">{name}</span>
          <span className="block">{owner}</span>
        </AppLink>
        <span className="mt-1.5 block">
          {now === 0 ? (unlisted.prs ? "Nothing needs you so far" : "Nothing needs you") : now === 1 ? "1 needs you" : `${now} need you`}
        </span>
      </th>
      {ACTIONS.map((a) => (
        <td key={a} className={cell}>
          <Tasks tasks={board.now[a].filter((t) => t.repo === repo)} repo={repo} news={news} />
        </td>
      ))}
      <td className={cn(cell, "text-muted-foreground")}>
        <ul className="space-y-1 pt-2">
          {later.map(({ key, n }) => (
            <li key={key}>
              {n} {LATER[key][n === 1 ? 0 : 1]}
            </li>
          ))}
        </ul>
        <div className="mt-1 space-y-1">
          <Unlisted repo={repo} unlisted={unlisted} short />
        </div>
      </td>
    </tr>
  );
}

function Tasks({ tasks, repo, news }: { tasks: Task[]; repo: string; news: RowNews }) {
  if (!tasks.length) return null;
  const rest = tasks.length - PER_CELL;
  return (
    <ul className="space-y-1.5">
      {tasks.slice(0, PER_CELL).map((t) => (
        <li key={news.key(t.url)} data-live={news.isNew(t.url) || undefined} className="rounded-md bg-card">
          <a
            href={t.url}
            target="_blank"
            rel="noreferrer"
            data-row-link
            className="block rounded-md px-2.5 py-2 leading-snug font-medium break-words transition-colors hover:bg-muted"
          >
            <span className="line-clamp-3">{t.title}</span>
            <span className={cn("mt-0.5 block font-normal", TEXT[t.tone])}>{t.reason}</span>
          </a>
        </li>
      ))}
      {rest > 0 && (
        <li>
          <AppLink
            href={boardHref({ repo })}
            className="inline-block px-2.5 py-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {rest} more
          </AppLink>
        </li>
      )}
    </ul>
  );
}
