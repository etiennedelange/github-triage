// What changed since you last looked, until you've seen it. Nothing is compared while the tab is
// hidden: when you come back, all you missed plays at once, one after the other.

import { compare, isNews, NOTHING_SEEN, type Change, type Lists } from "@/lib/news";
import type { WorkItem } from "@/lib/workbench";

import { createStore } from "./store";

export type News = Change & {
  at: number;
  /** ms before it plays: several at once take turns. */
  delay: number;
  /** `still`: it has played, and stays until you've seen it. `seen`: on its way out. */
  phase: "play" | "still" | "seen";
};

/** As in globals.css. */
const PLAY_MS = 700;
const CLEAR_MS = 1_100;
const LEAVE_MS = 320;
/** Between two changes, and the most a whole batch may be spread over. */
const STEP_MS = 270;
const SPREAD_MS = 2_400;
/** GitHub's own word on what you did comes a few seconds after yours. */
const QUIET_MS = 15_000;

const news = createStore<ReadonlyMap<string, News>>(new Map());
export const useNews = news.useValue;

let seen = NOTHING_SEEN;
/** When the last one started playing, so the next batch waits its turn too. */
let lastStart = 0;

const quietUntil = new Map<string, number>();
/** You're about to change it, so what comes of it isn't news. */
export function expectChange(id: string): void {
  quietUntil.set(id, Date.now() + QUIET_MS);
  markSeen(id);
}
const quiet = (id: string) => (quietUntil.get(id) ?? 0) > Date.now();

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `inView`: in the list on screen, so it takes a turn. */
export function observe(lists: Lists, inView: (item: WorkItem) => boolean): void {
  if (document.visibilityState === "hidden") return;
  const { seen: next, changes } = compare(seen, { ...lists, quiet });
  seen = next;
  const now = Date.now();
  const all = new Map(news.get());

  // It went back to what it was before you saw it.
  const byId = all.size ? new Map(lists.items.map((i) => [i.id, i])) : undefined;
  for (const [id, n] of news.get()) {
    const item = byId?.get(id);
    if (n.kind === "changed" && item && item !== n.item && !isNews(n.was, item)) all.delete(id);
    // You changed it yourself, so you know, or it went without a word.
    else if (n.kind !== "cleared" && !item && !next.items.has(id)) all.delete(id);
  }

  const still = reducedMotion();
  const step = Math.min(STEP_MS, SPREAD_MS / Math.max(1, changes.filter((c) => inView(c.item)).length));
  for (const change of changes) {
    const { id } = change.item;
    const old = all.get(id);
    const before = old?.phase === "seen" ? undefined : old;
    // Still new to you, whatever happened to it since.
    if (change.kind === "changed" && before?.kind === "new") continue;
    const entry = change.kind === "changed" && before?.kind === "changed" ? { ...change, was: before.was } : change;
    if (entry.kind === "changed" && !isNews(entry.was, entry.item)) {
      all.delete(id);
      continue;
    }
    if (still) {
      if (entry.kind === "cleared") all.delete(id);
      else all.set(id, { ...entry, at: now, delay: 0, phase: "still" });
      continue;
    }
    let delay = 0;
    if (inView(entry.item)) {
      lastStart = Math.max(now, lastStart + step);
      delay = Math.round(lastStart - now);
    }
    all.set(id, { ...entry, at: now, delay, phase: "play" });
    later(id, now, delay + (entry.kind === "cleared" ? CLEAR_MS : PLAY_MS), (n) =>
      n.kind === "cleared" ? undefined : { ...n, phase: "still" },
    );
  }
  if (all.size !== news.get().size || changes.length) news.set(all);
}

/** Changes one after a while, unless something newer took its place. */
function later(id: string, at: number, ms: number, to: (n: News) => News | undefined) {
  setTimeout(() => {
    const n = news.get().get(id);
    if (!n || n.at !== at) return;
    const all = new Map(news.get());
    const next = to(n);
    if (next) all.set(id, next);
    else all.delete(id);
    news.set(all);
  }, ms);
}

/** You've read it: its mark goes, and the old word folds away. */
export function markSeen(id: string): void {
  const n = news.get().get(id);
  if (!n || n.phase === "seen") return;
  news.set(new Map(news.get()).set(id, { ...n, phase: "seen" }));
  later(id, n.at, reducedMotion() ? 0 : LEAVE_MS, () => undefined);
}
