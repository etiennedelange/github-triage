import { createStore } from "@/client/store";
import type { ItemOf } from "@/lib/workbench";

/** An action that asks first: it's public, or it can't be undone. */
export type DialogRequest =
  | { type: "approve" | "approve-merge" | "request-changes" | "merge"; item: ItemOf<"pr"> }
  | { type: "comment"; item: ItemOf<"pr"> | ItemOf<"issue"> }
  | { type: "assign"; item: ItemOf<"issue"> }
  | { type: "delete" | "archive"; item: ItemOf<"branch"> }
  | { type: "dismiss"; item: ItemOf<"alert"> }
  /** Every Dependabot update that may be safe. Each is checked before it's offered. */
  | { type: "updates"; items: ItemOf<"pr">[] };

export const dialog = createStore<DialogRequest | null>(null);
export const openDialog = (request: DialogRequest) => dialog.set(request);
export const closeDialog = () => dialog.set(null);
