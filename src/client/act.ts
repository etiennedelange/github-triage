// Runs an action on GitHub and shows what came of it: the item changes on the spot, or a toast
// says why not and links to where you can do it by hand.

import { applyEffect } from "@/components/triage/live";
import { explainFailure, type ActionRequest } from "@/lib/actions";
import type { PlannedStep } from "@/lib/updates";
import type { ItemOf } from "@/lib/workbench";

import { api, dropBranch, json, queryClient } from "./api";
import { expectChange } from "./news";
import { createStore } from "./store";
import { toast } from "./toasts";

/** Items with an action under way. */
const busy = createStore<ReadonlySet<string>>(new Set());
export const useBusy = busy.useValue;

type Subject = { id: string; url: string };

/** `item`: what it's about. Resolves to whether it worked; failures are already shown. */
export async function act(item: Subject, action: ActionRequest, done: string): Promise<boolean> {
  if (busy.get().has(item.id)) return false;
  const problem = await send(item, action);
  toast(problem === null ? { tone: "ok", text: done } : { tone: "error", text: problem, href: item.url });
  return problem === null;
}

/** Runs it without a word: null if it worked, or what went wrong. */
async function send(item: Subject, action: ActionRequest): Promise<string | null> {
  if (busy.get().has(item.id)) return "Something else is already under way on it.";
  busy.set((s) => new Set(s).add(item.id));
  expectChange(item.id);
  try {
    const res = await api.action.$post({ json: action });
    if (res.status === 400) return await res.text();
    const result = await json(res);
    if (!result.ok) return explainFailure(action.type, result.error);
    if ("branch" in action) dropBranch(action.repo, action.branch);
    applyEffect(result.data);
    void queryClient.invalidateQueries({ queryKey: ["detail", item.id] });
    return null;
  } catch (err) {
    return `The request didn't complete (${err instanceof Error ? err.message : String(err)}). Check GitHub before trying again.`;
  } finally {
    busy.set((s) => new Set([...s].filter((id) => id !== item.id)));
  }
}

type PlannedUpdate = { item: ItemOf<"pr">; sha: string; step: PlannedStep };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Merges Dependabot's updates one after the other, and says once what came of them all. */
export async function runUpdates(plan: PlannedUpdate[]): Promise<void> {
  const done = { merge: 0, refresh: 0 };
  const failed: { item: ItemOf<"pr">; problem: string }[] = [];
  for (const { item, sha, step } of plan) {
    const type = step === "merge" ? "merge-update" : "refresh-update";
    const problem = await send(item, { type, repo: item.repo, number: item.pr.number, sha });
    if (problem === null) done[step]++;
    else failed.push({ item, problem });
  }
  const said = [
    done.merge > 0 && `Merged ${plural(done.merge, "update")}.`,
    done.refresh > 0 &&
      `${plural(done.refresh, "update")} will run ${done.refresh === 1 ? "its" : "their"} checks again; merge what passes after that.`,
  ].filter(Boolean);
  if (said.length) toast({ tone: "ok", text: said.join(" ") });
  if (failed.length === 1) toast({ tone: "error", text: `${name(failed[0].item)}: ${failed[0].problem}`, href: failed[0].item.url });
  else if (failed.length && failed.every((f) => f.problem === failed[0].problem))
    toast({ tone: "error", text: `${failed.length} updates weren't done: ${failed[0].problem}` });
  else if (failed.length)
    toast({
      tone: "error",
      text: `${failed.length} updates weren't done: ${failed.map((f) => `${name(f.item)} (${f.problem})`).join(" ")}`,
    });
}
const name = (item: ItemOf<"pr">) => `${item.repo}#${item.pr.number}`;
