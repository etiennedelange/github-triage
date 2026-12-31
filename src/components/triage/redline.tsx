import { ArrowDown } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { useNews, type News } from "@/client/news";
import { edits } from "@/lib/news";
import { cn } from "@/lib/utils";
import type { WorkItem } from "@/lib/workbench";

import { BRANCH_STATE, ciWords, prState, severityWords } from "./chips";
import { useWorkbench } from "./context";
import { rowId } from "./row";

/*
 * Redline: a change is shown as an edit. The old word is struck out beside the new one, and a mark
 * stands in the margin, until you've seen the item. What it does over time is in globals.css.
 */

const GLYPH = {
  // As wide as the characters are, so it stands in the same column.
  new: <span className="mx-[1.5px] inline-block size-1.5 rounded-full bg-current align-middle" />,
  changed: "~",
  cleared: "−",
};
const WORDS = { new: "New", changed: "Changed", cleared: "Cleared" } as const;

/** For the element that carries the change: the CSS plays by these. */
export const playing = (n: News | undefined) =>
  n && { "data-news": n.kind, "data-phase": n.phase, style: { "--wait": `${n.delay}ms` } as CSSProperties };

/** In the margin of whatever is `relative` around it, in its tone. */
export function Mark({ kind, className }: { kind: News["kind"]; className?: string }) {
  return (
    <span className={cn("redline-mark font-mono text-[15px] leading-6 font-medium text-tone", className)}>
      <span aria-hidden>{GLYPH[kind]}</span>
      <span className="sr-only">{WORDS[kind]}: </span>
    </span>
  );
}

/** How the item was before the change you haven't seen yet, and which of its states that's about. */
export function useEdits(item: WorkItem): { news?: News; was?: WorkItem; state: boolean; checks: boolean } {
  const news = useNews().get(item.id);
  if (news?.kind !== "changed") return { state: false, checks: false };
  return { news, was: news.was, ...edits(news.was, item) };
}

/** `was`: what it said, if it said anything. `brief`: the new word goes too once seen, as the row doesn't normally say it. */
export function Edit({ news, was, brief, children }: { news?: News; was?: string; brief?: boolean; children?: ReactNode }) {
  return (
    <span {...playing(news)} data-brief={brief || undefined} className="redline-edit inline-flex min-w-0 text-[13px] whitespace-nowrap">
      {was && (
        <del className="text-muted-foreground">
          <span className="sr-only">Was </span>
          {was}
          <span className="sr-only">, now </span>
        </del>
      )}
      <ins>{children}</ins>
    </span>
  );
}

export const checksWere = (was?: WorkItem) => (was?.kind === "pr" && was.pr.checks !== "none" ? ciWords(was.pr.checks) : undefined);

export function stateWas(was?: WorkItem): string | undefined {
  switch (was?.kind) {
    case "pr":
      return prState(was.pr, was.mine)[1];
    case "alert":
      return severityWords(was.alert.severity);
    case "branch":
      return BRANCH_STATE[was.branch.reason].words;
  }
}

/** News you'd have to scroll down for. Once you've had it on screen, it no longer counts. `rows`: the items listed now. */
export function NewsBelow({ rows }: { rows: WorkItem[] }) {
  const news = useNews();
  const waiting = rows
    .flatMap(({ id }) => {
      const n = news.get(id);
      return n && n.kind !== "cleared" && n.phase !== "seen" ? [`${n.at} ${id}`] : [];
    })
    .join("\n");
  const [below, setBelow] = useState<string[]>([]);
  // By item, which of its changes: the next one counts again.
  const met = useRef(new Map<string, string>());

  useEffect(() => {
    const stream = document.getElementById("stream");
    if (!stream || !waiting) return;
    const ats = new Map<string, string>();
    const seen = new IntersectionObserver(
      (entries) => {
        const at = new Map(entries.map((e) => [e.target.id, e]));
        setBelow((now) => [
          ...now.filter((id) => !at.has(id)),
          ...[...at].flatMap(([id, e]) => (!e.isIntersecting && e.boundingClientRect.top >= e.rootBounds!.bottom - 1 ? [id] : [])),
        ]);
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          met.current.set(target.id, ats.get(target.id)!);
          seen.unobserve(target);
        }
      },
      { root: stream, threshold: 0.5 },
    );
    for (const line of waiting.split("\n")) {
      const gap = line.indexOf(" ");
      const row = document.getElementById(rowId(line.slice(gap + 1)));
      const at = line.slice(0, gap);
      if (!row || met.current.get(row.id) === at) continue;
      ats.set(row.id, at);
      seen.observe(row);
    }
    return () => {
      seen.disconnect();
      setBelow([]);
    };
  }, [waiting]);

  if (!below.length) return null;
  const go = () => {
    const rows = below.flatMap((id) => document.getElementById(id) ?? []);
    const next = rows.toSorted((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).at(0);
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    next?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    next?.querySelector<HTMLElement>("[data-row-link]")?.focus({ preventScroll: true });
  };
  return (
    <div className="pointer-events-none sticky bottom-4 z-10 flex h-0 items-end justify-end pr-4">
      <button
        type="button"
        onClick={go}
        aria-label="Go to the new item below"
        title="Go to the new item below"
        className="pointer-events-auto grid size-11 cursor-pointer place-items-center rounded-full border bg-card shadow-md hover:bg-muted"
      >
        <ArrowDown aria-hidden className="size-5" />
      </button>
    </div>
  );
}

const KIND: Record<WorkItem["kind"], string> = { pr: "Pull request", issue: "Issue", alert: "Alert", branch: "Branch", event: "Activity" };
const LISTED = 5;

/** The same news where there's no list to show it in. `items`: what counts as waiting. */
export function NewsList({ items }: { items: WorkItem[] }) {
  const news = useNews();
  const { jump } = useWorkbench();
  const shown = items.flatMap((item) => {
    const n = news.get(item.id);
    return n && n.kind !== "cleared" && n.phase !== "seen" ? [{ item, n }] : [];
  });
  if (!shown.length) return null;
  return (
    <ul aria-label="New since you last looked" className="mt-6 w-full max-w-md space-y-1 text-left">
      {shown.slice(0, LISTED).map(({ item, n }) => (
        <li key={item.id} data-tone={item.tone} {...playing(n)} className="relative">
          <Mark kind={n.kind} className="absolute top-1 left-1" />
          <button
            type="button"
            onClick={() => jump(item.id)}
            className="flex min-h-8 w-full cursor-pointer items-baseline gap-2.5 rounded-md py-1 pr-2 pl-5 text-sm leading-6 hover:bg-muted"
          >
            <span className="shrink-0 text-[13px] text-tone">{KIND[item.kind]}</span>
            <span className="min-w-0 truncate">{item.title}</span>
          </button>
        </li>
      ))}
      {shown.length > LISTED && <li className="pl-5 text-[13px] text-muted-foreground">{shown.length - LISTED} more in the inbox</li>}
    </ul>
  );
}
