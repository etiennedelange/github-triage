import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { createStore } from "@/client/store";
import { cn } from "@/lib/utils";
import type { QueueId } from "@/lib/workbench";

type FoldId = "rail" | "running" | "finished" | "queues" | "repos" | `group ${QueueId}`;

/** Which lists you folded; remembered. The key is from when only the workflows folded. */
export const folded = createStore<FoldId[]>([], {
  key: "triage-workflows-folded",
  parse: (raw) => (Array.isArray(raw) ? (raw as FoldId[]) : []),
});
export const setOpen = (id: FoldId, open: boolean) => folded.set((now) => [...now.filter((f) => f !== id), ...(open ? [] : [id])]);

/** A heading's button, which folds what's under it. `summary`: what a folded list still says. */
export function FoldButton({
  open,
  controls,
  onClick,
  summary,
  className,
  children,
}: {
  open: boolean;
  /** The id of what it folds. */
  controls: string;
  onClick: () => void;
  summary?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      onClick={onClick}
      className={cn("flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md text-left hover:bg-muted/60", className)}
    >
      {children}
      <ChevronDown
        aria-hidden
        className={cn("size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", !open && "-rotate-90")}
      />
      {!open && summary && (
        <span className="ml-auto flex min-w-0 gap-2 text-[13px] font-normal whitespace-nowrap text-muted-foreground tabular-nums">
          {summary}
        </span>
      )}
    </button>
  );
}
