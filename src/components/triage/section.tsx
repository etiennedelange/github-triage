import { Info } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { FxNumber, FxText } from "./refresh-fx";

/** Rows a list shows before "Show all". */
export const ROWS_SHOWN = 8;

/** A group or list on the board: a heading line over one-line rows. */
export function Section({
  id,
  title,
  what,
  count,
  atLeast,
  status,
  problem,
  notice,
  about,
  later,
  children,
}: {
  id: string;
  title: string;
  what?: string;
  count: number;
  atLeast?: boolean;
  /** Shown in place of the count. */
  status?: string;
  problem?: ReactNode;
  /** Something you need to know to trust the list, so always in view. */
  notice?: ReactNode;
  /** What the list covers, behind the info button. */
  about?: ReactNode;
  /** Can wait: a quieter heading, and only the first rows until you ask for all. */
  later?: boolean;
  children: ReactNode[];
}) {
  const [all, setAll] = useState(false);
  const [explained, setExplained] = useState(false);
  const Heading = later ? "h3" : "h2";
  const shown = later && !all ? children.slice(0, ROWS_SHOWN) : children;
  return (
    <section id={id} data-fx-panel aria-labelledby={`${id}-title`} className="scroll-mt-4 border-t pt-1.5">
      <div className="flex min-h-8 items-center gap-x-2">
        <Heading id={`${id}-title`} className={cn("text-sm", later ? "font-medium" : "text-base font-semibold")}>
          <FxText text={title} />
        </Heading>
        <span className={cn("text-sm text-muted-foreground tabular-nums", problem && "text-destructive")}>
          {status ?? (
            <>
              <FxNumber value={count} />
              {atLeast && "+"}
            </>
          )}
        </span>
        {what && <span className="truncate text-xs text-muted-foreground">{what}</span>}
        {about && (
          <button
            type="button"
            aria-expanded={explained}
            aria-label={`About ${title}`}
            onClick={() => setExplained(!explained)}
            className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Info aria-hidden className="size-3.5" />
          </button>
        )}
        {later && children.length > ROWS_SHOWN && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className="ml-auto h-7 cursor-pointer text-xs font-medium text-primary hover:underline"
          >
            {all ? "Show fewer" : `Show all ${children.length}`}
          </button>
        )}
      </div>
      {explained && <div className="space-y-1 pb-1.5 text-xs text-muted-foreground">{about}</div>}
      {problem && <div className="pb-2">{problem}</div>}
      {shown.length > 0 && <ul>{shown}</ul>}
      {notice && <footer className="space-y-1 py-1.5 text-xs text-muted-foreground">{notice}</footer>}
    </section>
  );
}
