// Runs an action on GitHub and shows what came of it: the item changes on the spot, or a toast
// says why not and links to where you can do it by hand.

import { applyEffect } from "@/components/triage/live";
import { explainFailure, type ActionRequest } from "@/lib/actions";

import { api, dropBranch, json, queryClient } from "./api";
import { expectChange } from "./news";
import { createStore } from "./store";
import { toast } from "./toasts";

/** Items with an action under way. */
const busy = createStore<ReadonlySet<string>>(new Set());
export const useBusy = busy.useValue;

/** `item`: what it's about. Resolves to whether it worked; failures are already shown. */
export async function act(item: { id: string; url: string }, action: ActionRequest, done: string): Promise<boolean> {
  if (busy.get().has(item.id)) return false;
  busy.set((s) => new Set(s).add(item.id));
  expectChange(item.id);
  const failed = (text: string) => (toast({ tone: "error", text, href: item.url }), false);
  try {
    const res = await api.action.$post({ json: action });
    if (res.status === 400) return failed(await res.text());
    const result = await json(res);
    if (!result.ok) return failed(explainFailure(action.type, result.error));
    if ("branch" in action) dropBranch(action.repo, action.branch);
    applyEffect(result.data);
    void queryClient.invalidateQueries({ queryKey: ["detail", item.id] });
    toast({ tone: "ok", text: done });
    return true;
  } catch (err) {
    return failed(`The request didn't complete (${err instanceof Error ? err.message : String(err)}). Check GitHub before trying again.`);
  } finally {
    busy.set((s) => new Set([...s].filter((id) => id !== item.id)));
  }
}
