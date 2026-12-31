// Asks GitHub for everything again. Hardly ever needed: while the live connection is up, changes come by themselves.

import { refreshAll } from "./api";
import { createStore } from "./store";
import { toast } from "./toasts";

const syncing = createStore(false);
export const useSyncing = syncing.useValue;

export async function sync(): Promise<void> {
  if (syncing.get()) return;
  syncing.set(true);
  try {
    await refreshAll();
  } catch (err) {
    toast({ tone: "error", text: `Couldn't sync (${err instanceof Error ? err.message : String(err)}). What's here is from before.` });
  } finally {
    syncing.set(false);
  }
}
