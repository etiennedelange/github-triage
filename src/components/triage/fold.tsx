import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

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

const FOLD_MS = 180;

/**
 * Opens and closes `ref` along one side, and keeps it on the page (`shown`) until it has closed. Pressed again halfway,
 * it turns back from where it is. What is open from the start just stands there.
 */
export function useFold<T extends HTMLElement>(open: boolean, side: "height" | "width") {
  const ref = useRef<T>(null);
  const was = useRef(open);
  const playing = useRef<Animation>(undefined);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || was.current === open) return;
    was.current = open;
    const now = () => ({ [side]: `${el.getBoundingClientRect()[side]}px`, opacity: getComputedStyle(el).opacity });
    const shut = { [side]: "0px", opacity: "0" };
    const halfway = playing.current && now();
    playing.current?.cancel();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const full = { ...now(), opacity: "1" };
    // Clipped only while it moves: what stands out of a row, like its mark, shows again after.
    el.style.overflow = "clip";
    const animation = el.animate([halfway ?? (open ? shut : full), open ? full : shut], {
      duration: still ? 0 : FOLD_MS,
      easing: "cubic-bezier(0.3, 0, 0.1, 1)",
      fill: open ? "none" : "forwards",
    });
    playing.current = animation;
    animation.onfinish = () => {
      playing.current = undefined;
      el.style.overflow = "";
      if (!open) setShown(false);
    };
  }, [open, side]);
  return { ref, shown };
}

/** What a FoldButton folds. It's only on the page while open, or on its way. */
export function Unfold({ open, id, children }: { open: boolean; id: string; children: ReactNode }) {
  const { ref, shown } = useFold<HTMLDivElement>(open, "height");
  if (!shown) return null;
  return (
    <div ref={ref} id={id} data-fold inert={!open} className="flow-root">
      {children}
    </div>
  );
}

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
        className={cn(
          "size-4 shrink-0 text-muted-foreground transition-transform duration-180 motion-reduce:transition-none",
          !open && "-rotate-90",
        )}
      />
      {!open && summary && (
        <span className="ml-auto flex min-w-0 gap-2 text-[13px] font-normal whitespace-nowrap text-muted-foreground tabular-nums">
          {summary}
        </span>
      )}
    </button>
  );
}
