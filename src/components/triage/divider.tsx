import { useRef } from "react";

import { createStore } from "@/client/store";
import { parsePanes, type Pane, type Panes } from "@/lib/panes";
import { cn } from "@/lib/utils";

/** How wide you made the rail and the list; remembered. */
export const panes = createStore<Panes>({}, { key: "triage-panes", parse: parsePanes });

const STEP = 16;

/**
 * The line between two panes, which you drag to move. Arrow keys, Home and End do the same;
 * a double click or Enter goes back to the usual width.
 */
export function Divider({
  pane,
  label,
  width,
  min,
  max,
  dragging,
  onDrag,
}: {
  /** The one to its left, whose width it sets. */
  pane: Pane;
  label: string;
  width: number;
  min: number;
  max: number;
  dragging: boolean;
  /** Where it is while you drag; undefined once you let go. */
  onDrag: (width: number | undefined) => void;
}) {
  const from = useRef<{ x: number; width: number }>(undefined);
  const save = (to: number | undefined) =>
    panes.set((now) => ({ ...now, [pane]: to === undefined ? undefined : Math.min(Math.max(to, min), max) }));
  const at = (e: React.PointerEvent) => Math.min(Math.max(from.current!.width + e.clientX - from.current!.x, min), max);
  const keys: Record<string, () => void> = {
    ArrowLeft: () => save(width - STEP),
    ArrowRight: () => save(width + STEP),
    Home: () => save(min),
    End: () => save(max),
    Enter: () => save(undefined),
  };
  return (
    <div className="relative z-20 w-0 shrink-0">
      {/* A separator you can move is a control: https://www.w3.org/WAI/ARIA/apg/patterns/windowsplitter/ */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={min}
        aria-valuemax={max}
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        title="Drag to resize. Double-click to reset"
        // Mostly to the right of the line: the list's scrollbar is on the left.
        className={cn(
          "absolute inset-y-0 -left-0.75 w-2.5 cursor-col-resize touch-none outline-none select-none pointer-coarse:w-4",
          "after:absolute after:inset-y-0 after:left-0.5 after:w-0.5 after:bg-line-strong after:opacity-0 after:transition-opacity motion-reduce:after:transition-none",
          "hover:after:opacity-100 focus-visible:after:bg-ring focus-visible:after:opacity-100",
          dragging && "after:bg-muted-foreground after:opacity-100",
        )}
        // Or the text beside it gets selected.
        onMouseDown={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { x: e.clientX, width };
        }}
        onPointerMove={(e) => from.current && (dragging || e.clientX !== from.current.x) && onDrag(at(e))}
        onPointerUp={(e) => {
          if (from.current && dragging) save(at(e));
          from.current = undefined;
          onDrag(undefined);
        }}
        onLostPointerCapture={() => {
          from.current = undefined;
          onDrag(undefined);
        }}
        onDoubleClick={() => save(undefined)}
        onKeyDown={(e) => {
          if (!keys[e.key] || e.metaKey || e.ctrlKey || e.altKey) return;
          e.preventDefault();
          keys[e.key]();
        }}
      />
    </div>
  );
}
