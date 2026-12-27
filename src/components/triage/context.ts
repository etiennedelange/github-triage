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
  /** Selects an item wherever it is, changing the filters if they hide it. */
  jump: (id: string) => void;
};
export const WorkbenchContext = createContext<Workbench>({ viewer: "", items: new Map(), open: () => {}, close: () => {}, jump: () => {} });
export const useWorkbench = () => use(WorkbenchContext);

/** The bot group in "Incoming" starts folded; how you leave it is remembered. */
export const botsOpen = createStore(false, { key: "triage-bots-open", parse: (raw) => raw === true });
/** Small screens: what covers the list. */
export const overlay = createStore<"rail" | "inspector" | null>(null);
