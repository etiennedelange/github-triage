// The app's state. GitHub's side is demo data held in memory: actions change it as GitHub would, and
// a reload brings it back. Your side (marks, workspaces, what you've read) is saved in this browser.

import { createContext, useContext } from "react";
import { z } from "zod";

import { createStore } from "../client/store";
import { toast } from "../client/toasts";
import { demoData, quietData } from "./demo/data";
import type { CheckRun, GitHubData, Item, Mark, Marks, PrItem } from "./domain/types";
import { initial, parseWorkspaces, type Workspaces } from "./domain/workspaces";

/** Lets you see each state the real thing can be in. Picked in Settings. */
export const SCENARIOS = {
  live: { label: "Connected", hint: "Everything loaded" },
  loading: { label: "First load", hint: "Nothing has arrived yet" },
  stale: { label: "Out of date", hint: "The last sync was 3 hours ago" },
  error: { label: "Sync failed", hint: "GitHub’s rate limit was reached" },
  offline: { label: "Disconnected", hint: "GitHub access was revoked" },
  partial: { label: "Alerts not permitted", hint: "The token can’t read security alerts" },
  quiet: { label: "All clear", hint: "Nothing is open" },
} as const;
export type Scenario = keyof typeof SCENARIOS;

export const scenario = createStore<Scenario>("live");
export const github = createStore<GitHubData>(demoData());
export const lastSync = createStore(Date.now() - 2 * 60_000);
export const syncing = createStore(false);
export const clock = createStore(Date.now());
setInterval(() => clock.set(Date.now()), 30_000);

const mark = z.object({
  pinned: z.boolean().optional(),
  reviewed: z.boolean().optional(),
  dismissed: z.boolean().optional(),
  snoozedUntil: z.number().optional(),
});
export const marks = createStore<Marks>({}, { key: "dispatch-marks", parse: (raw) => z.record(z.string(), mark).parse(raw) });
export const workspaces = createStore<Workspaces>(initial, { key: "dispatch-workspaces", parse: parseWorkspaces });
/** Activity you've marked as read. */
export const seen = createStore<string[]>([], { key: "dispatch-seen", parse: (raw) => z.array(z.string()).parse(raw) });
/** Only these repositories; empty means all. */
export const scope = createStore<string[]>([], { key: "dispatch-scope", parse: (raw) => z.array(z.string()).parse(raw) });

export type Detail = { type: "item" | "repo" | "branch"; id: string };
export const detail = createStore<Detail | null>(null);
export const recent = createStore<string[]>([]);
export const paletteOpen = createStore(false);
export const settingsOpen = createStore(false);

export function openDetail(next: Detail) {
  detail.set(next);
  if (next.type === "item") recent.set((all) => [next.id, ...all.filter((id) => id !== next.id)].slice(0, 5));
}
export const openItem = (id: string) => openDetail({ type: "item", id });

export function setScenario(next: Scenario) {
  scenario.set(next);
  github.set(next === "quiet" ? quietData() : { ...demoData(), ...(next === "partial" && { alerts: null }) });
  lastSync.set(Date.now() - (next === "stale" ? 3 * 60 : next === "error" ? 48 : next === "offline" ? 26 * 60 : 2) * 60_000);
  clock.set(Date.now());
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A stand-in for a sync: it takes a moment, then a stale, failed or lost connection recovers. */
export async function sync() {
  if (syncing.get()) return;
  syncing.set(true);
  await pause(1100);
  if (["stale", "error", "offline", "loading"].includes(scenario.get())) scenario.set("live");
  lastSync.set(Date.now());
  clock.set(Date.now());
  syncing.set(false);
}

// --- Your marks: this browser only ---

const setMark = (ids: string[], change: Mark) =>
  marks.set((all) => ({ ...all, ...Object.fromEntries(ids.map((id) => [id, { ...all[id], ...change }])) }));

function markWithUndo(ids: string[], change: Mark, done: string) {
  const before = marks.get();
  setMark(ids, change);
  toast({ tone: "ok", text: `${ids.length > 1 ? `${ids.length} items` : "Item"} ${done}`, undo: () => marks.set(before) });
}
export const snooze = (ids: string[], until: number, label: string) =>
  markWithUndo(ids, { snoozedUntil: until, dismissed: false, reviewed: false }, `snoozed ${label.toLowerCase()}`);
export const dismiss = (ids: string[]) => markWithUndo(ids, { dismissed: true, snoozedUntil: undefined }, "dismissed from your queue");
export const markReviewed = (ids: string[]) => markWithUndo(ids, { reviewed: true, snoozedUntil: undefined }, "marked as reviewed");
export const restore = (ids: string[]) =>
  markWithUndo(ids, { dismissed: false, reviewed: false, snoozedUntil: undefined }, "back in your queue");
export const togglePin = (id: string) => setMark([id], { pinned: !marks.get()[id]?.pinned });

// --- GitHub's side: simulated ---

export type Mutation = {
  id: string;
  label: string;
  /** Asked before it runs: others would see it, or it can't be undone. */
  ask: { title: string; body: string; confirm: string; danger?: boolean };
  done: string;
  apply: (data: GitHubData) => GitHubData;
};
export const confirming = createStore<Mutation | null>(null);

const editPr = (item: PrItem, change: Partial<PrItem["pr"]>) => (data: GitHubData) => ({
  ...data,
  prs: data.prs.map((p) => (p.repo === item.repo && p.number === item.pr.number ? { ...p, ...change } : p)),
});
const withoutPr = (item: PrItem) => (data: GitHubData) => ({
  ...data,
  prs: data.prs.filter((p) => !(p.repo === item.repo && p.number === item.pr.number)),
});

/** What you could do to this item on GitHub, given its state. The first is the way forward. */
export function mutationsFor(item: Item, viewer: string): Mutation[] {
  if (item.kind === "alert") {
    const without = (data: GitHubData) => ({ ...data, alerts: data.alerts && data.alerts.filter((a) => a.id !== item.id) });
    return [
      {
        id: "dismiss-alert",
        label: "Dismiss alert on GitHub",
        ask: {
          title: "Dismiss this alert on GitHub?",
          body: `“${item.title}” closes for everyone in ${item.repo}. Dismissing it doesn’t fix the problem.`,
          confirm: "Dismiss alert",
          danger: true,
        },
        done: "Alert dismissed",
        apply: without,
      },
    ];
  }
  if (item.kind === "issue") {
    const { number, repo, assignees } = item.issue;
    const edit = (next: string[]) => (data: GitHubData) => ({
      ...data,
      issues: data.issues.map((i) => (i.repo === repo && i.number === number ? { ...i, assignees: next } : i)),
    });
    return [
      item.assigned
        ? {
            id: "unassign",
            label: "Unassign me",
            ask: { title: `Unassign yourself from #${number}?`, body: `${repo} will show it without you.`, confirm: "Unassign me" },
            done: `Unassigned from #${number}`,
            apply: edit(assignees.filter((a) => a !== viewer)),
          }
        : {
            id: "assign",
            label: "Assign to me",
            ask: { title: `Assign #${number} to yourself?`, body: `Everyone who follows ${repo} can see it.`, confirm: "Assign to me" },
            done: `#${number} assigned to you`,
            apply: edit([...assignees, viewer]),
          },
      {
        id: "close",
        label: "Close issue",
        ask: {
          title: `Close #${number}?`,
          body: `“${item.title}” closes in ${repo}. You can reopen it on GitHub.`,
          confirm: "Close issue",
          danger: true,
        },
        done: `#${number} closed`,
        apply: (data) => ({ ...data, issues: data.issues.filter((i) => !(i.repo === repo && i.number === number)) }),
      },
    ];
  }
  const { pr } = item;
  const out: Mutation[] = [];
  if (item.reviewRequested) {
    const reviewers = pr.reviewers.filter((r) => r !== viewer);
    out.push(
      {
        id: "approve",
        label: "Approve",
        ask: {
          title: `Approve #${pr.number}?`,
          body: `${pr.author} and everyone in ${pr.repo} will see your approval.`,
          confirm: "Approve",
        },
        done: `#${pr.number} approved`,
        apply: editPr(item, { reviewDecision: "approved", reviewers }),
      },
      {
        id: "request-changes",
        label: "Request changes",
        ask: {
          title: `Request changes on #${pr.number}?`,
          body: `This blocks the merge until you approve it.`,
          confirm: "Request changes",
        },
        done: `Changes requested on #${pr.number}`,
        apply: editPr(item, { reviewDecision: "changes_requested", reviewers }),
      },
    );
  }
  if (item.status.label === "Ready to merge")
    out.push({
      id: "merge",
      label: "Merge",
      ask: {
        title: `Merge #${pr.number} into ${pr.base}?`,
        body: `“${pr.title}” is approved, its ${item.checks.length} checks passed and it has no conflicts. Merging can’t be undone.`,
        confirm: "Merge pull request",
      },
      done: `#${pr.number} merged`,
      apply: withoutPr(item),
    });
  if (item.checks.some((c) => c.conclusion === "failure"))
    out.push({
      id: "rerun",
      label: "Re-run failed checks",
      ask: {
        title: `Re-run the failed checks on #${pr.number}?`,
        body: "This uses CI minutes. Checks that passed aren’t run again.",
        confirm: "Re-run checks",
      },
      done: `Checks re-running on #${pr.number}`,
      apply: (data) => ({
        ...data,
        checks: data.checks.map((c): CheckRun =>
          c.repo === item.repo && c.pr === pr.number && c.conclusion === "failure"
            ? { ...c, conclusion: "running", summary: undefined, at: new Date().toISOString() }
            : c,
        ),
      }),
    });
  if (item.mine)
    out.push({
      id: "close-pr",
      label: "Close pull request",
      ask: {
        title: `Close #${pr.number} without merging?`,
        body: `The branch ${pr.head} stays. You can reopen it on GitHub.`,
        confirm: "Close pull request",
        danger: true,
      },
      done: `#${pr.number} closed`,
      apply: withoutPr(item),
    });
  return out;
}

export const deleteBranch = (repo: string, name: string): Mutation => ({
  id: "delete-branch",
  label: "Delete branch",
  ask: {
    title: `Delete ${name}?`,
    body: `The branch goes from ${repo} for everyone. Commits that were never merged go with it.`,
    confirm: "Delete branch",
    danger: true,
  },
  done: `${name} deleted`,
  apply: (data) => ({ ...data, branches: data.branches.filter((b) => !(b.repo === repo && b.name === name)) }),
});

export async function runMutation(m: Mutation) {
  await pause(700);
  github.set(m.apply);
  toast({ tone: "ok", text: `${m.done} in the demo. Nothing was sent to GitHub.` });
}

// --- What the views read ---

export type View = {
  /** Within the chosen repositories. */
  data: GitHubData;
  /** Everything open, ranked. */
  items: Item[];
  /** `items` without what you snoozed, dismissed or marked as reviewed. */
  active: Item[];
  marks: Marks;
  now: number;
  loading: boolean;
  /** False while disconnected: you can read, not act. */
  canAct: boolean;
};
export const ViewContext = createContext<View | null>(null);
export function useView(): View {
  const view = useContext(ViewContext);
  if (!view) throw new Error("useView needs ViewContext");
  return view;
}
