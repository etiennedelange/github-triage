import { useState, type ReactNode } from "react";

import { useActivity } from "@/client/api";
import { ACTIONS, type Board, type RepoLoad } from "@/lib/board";
import type { BranchReport } from "@/lib/github/branches";
import type { SecurityReport } from "@/lib/github/security";
import { balancedSplit } from "@/lib/layout";

import { laterSections } from "./can-wait";
import { TaskRow } from "./rows";
import { Section } from "./section";
import { ACTION_LABEL, loaded, MoreOnGitHub, Unlisted, type BoardSection, type Loaded, type More, type RowNews } from "./shared";

/** Heights in px, close enough to balance the columns without measuring. */
const ROW = 30;
const HEADING = 40;
const GAP = 14;

/** What to do next, in order, then everything that can wait, flowing down two even columns. */
export function Todo({
  board,
  load,
  more,
  notice,
  onlyNow,
  security,
  branches,
  repo,
  oauth,
  news,
}: {
  board: Board;
  /** The filtered repo's, if there's a filter. */
  load?: RepoLoad;
  more: More;
  /** Why the alerts may not be complete; shown with them. */
  notice: ReactNode;
  /** Narrowed to one reason: leave out what can wait. */
  onlyNow: boolean;
  security: Loaded<SecurityReport>;
  branches: Loaded<BranchReport>;
  repo?: string;
  oauth: boolean;
  news: RowNews;
}) {
  const activity = loaded(useActivity());
  const now: BoardSection[] = ACTIONS.filter((a) => board.now[a].length > 0 || (a === "secure" && notice)).map((action) => {
    const tasks = board.now[action];
    return {
      id: action,
      later: false,
      rows: tasks.length,
      node: (
        <Section
          key={action}
          id={action}
          title={ACTION_LABEL[action].verb}
          what={ACTION_LABEL[action].what}
          count={tasks.length}
          notice={action === "secure" && notice}
        >
          {tasks.map((t) => (
            <TaskRow key={news.key(t.url)} task={t} live={news.isNew(t.url)} />
          ))}
        </Section>
      ),
    };
  });
  const later = onlyNow ? [] : laterSections({ later: board.later, more, security, branches, activity, repo, oauth, news });
  const sections = [...now, ...later];

  // Where the second column starts. It moves only when that evens things out by more than a row or two.
  const [split, setSplit] = useState(0);
  const heights = sections.map((s) => HEADING + s.rows * ROW);
  const next = balancedSplit(heights, split, GAP, split === 0 ? 1 : undefined);
  if (next !== split) setSplit(next);

  const column = (part: BoardSection[]) => (
    <div className="flex min-w-0 flex-col gap-3.5">
      {part.map((s) => (s === later[0] ? [<LaterHeading key="later" />, s.node] : s.node))}
    </div>
  );
  return (
    <>
      <div className="grid gap-x-10 gap-y-3.5 lg:grid-cols-2">
        {column(sections.slice(0, next))}
        {column(sections.slice(next))}
      </div>
      {!onlyNow && (
        <div className="space-y-1 text-sm text-muted-foreground">
          <MoreOnGitHub more={more.review} what="review requests" />
          <MoreOnGitHub more={more.mine} what="your pull requests" />
          <MoreOnGitHub more={more.assigned} what="issues assigned to you" />
          {load && <Unlisted repo={load.repo} unlisted={load.unlisted} />}
        </div>
      )}
    </>
  );
}

const LaterHeading = () => <h2 className="-mb-2 border-t pt-2.5 text-base font-semibold">Can wait</h2>;
