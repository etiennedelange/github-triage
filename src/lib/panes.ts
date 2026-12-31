// How wide the queues and repos, the list and the open item are beside each other. Pure; in CSS pixels.

/** What you dragged them to. The open item gets the rest. */
export type Panes = { rail?: number; list?: number };
export type Pane = keyof Panes;
type Width = { width: number; min: number; max: number };

/** The least an open item can be read in. */
const ITEM_MIN = 448;
const RAIL = { min: 200, usual: 256, max: 420 };
const LIST = { min: 320, max: 496 };

const clamp = (n: number, min: number, max: number) => Math.round(Math.min(Math.max(n, min), max));

/** `docked`: the rail stands beside the list. A width that no longer fits gives way, and is back once it does. */
export function paneWidths(screen: number, chosen: Panes, docked: boolean): Record<Pane, Width> {
  const railMax = clamp(screen - LIST.min - ITEM_MIN, RAIL.min, RAIL.max);
  const rail = clamp(chosen.rail ?? RAIL.usual, RAIL.min, railMax);
  const max = Math.max(LIST.min, screen - (docked ? rail : 0) - ITEM_MIN);
  const list = clamp(chosen.list ?? clamp(screen * 0.31, 368, LIST.max), LIST.min, max);
  return { rail: { width: rail, min: RAIL.min, max: railMax }, list: { width: list, min: LIST.min, max } };
}

/** Reads what was saved, dropping what isn't a width. */
export function parsePanes(raw: unknown): Panes {
  const { rail, list } = (typeof raw === "object" && raw !== null ? raw : {}) as Record<Pane, unknown>;
  const width = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : undefined);
  return { rail: width(rail), list: width(list) };
}
