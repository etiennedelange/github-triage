import { createContext, use } from "react";

import { createStore } from "@/client/store";
import type { WorkItem } from "@/lib/workbench";

/** What anything on the workbench may need to know or do. */
export type Workbench = {
  viewer: string;
  items: ReadonlyMap<string, WorkItem>;
  /** The item open in the inspector. */
  active?: WorkItem;
  /** Opens it in the inspector; on small screens, over the list. */
  open: (id: string) => void;
  /** Closes it, leaving nothing selected. */
  close: () => void;
  /** The page beside the list has the list's room too. */
  wide: boolean;
  /** Gives it that room, or the list its room back. */
  widen: (on: boolean) => void;
  /** Selects an item wherever it is, changing the filters if they hide it. */
  jump: (id: string) => void;
};
export const WorkbenchContext = createContext<Workbench>({
  viewer: "",
  items: new Map(),
  open: () => {},
  close: () => {},
  wide: false,
  widen: () => {},
  jump: () => {},
});
export const useWorkbench = () => use(WorkbenchContext);

/** The bot group in "Incoming" starts folded; how you leave it is remembered. */
export const botsOpen = createStore(false, { key: "triage-bots-open", parse: (raw) => raw === true });
/** What covers the list. */
export const overlay = createStore<"rail" | "inspector" | null>(null);

/** Queues and repos beside the list, where there's room. Until you choose, only on a screen with room to spare. */
const railChoice = createStore<boolean | undefined>(undefined, {
  key: "triage-rail",
  parse: (raw) => (typeof raw === "boolean" ? raw : undefined),
});
export const ROOM_FOR_RAIL = "(min-width: 80rem)";
export const ROOM_TO_SPARE = "(min-width: 110rem)";
export const useRailChoice = railChoice.useValue;
/** The tour shows them for as long as it talks about them, without changing your choice. */
export const railPeek = createStore(false);
export const toggleRail = () =>
  matchMedia(ROOM_FOR_RAIL).matches ? railChoice.set((on) => !(on ?? matchMedia(ROOM_TO_SPARE).matches)) : overlay.set("rail");
