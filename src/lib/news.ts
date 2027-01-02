// What changed since you last looked: which items came, went or say something else now. The rows
// show it as an edit (src/components/triage/redline.tsx). Pure, for the tests.

import type { PullRequest } from "./triage";
import type { QueueId, WorkItem } from "./workbench";

export type Change =
  | { kind: "new"; item: WorkItem }
  /** `was`: the item as you last saw it. */
  | { kind: "changed"; item: WorkItem; was: WorkItem }
  /** `after`: the item it stood under, if there was one. */
  | { kind: "cleared"; item: WorkItem; after?: string };

/** The lists as you last saw them. A kind joins `known` once its list is in: until then all of it would be new. */
export type Seen = { known: ReadonlySet<WorkItem["kind"]>; items: ReadonlyMap<string, WorkItem> };
export const NOTHING_SEEN: Seen = { known: new Set(), items: new Map() };

export type Lists = {
  items: WorkItem[];
  /** Kinds whose list is in and current. The others stay as you saw them. */
  ready: ReadonlySet<WorkItem["kind"]>;
  /** Queues GitHub holds more of than were fetched: their oldest item can slide off the end, or back on. */
  capped?: ReadonlySet<QueueId>;
  /** Alerts nobody could look for this time: gone from the list doesn't mean fixed. */
  unread?: (item: WorkItem) => boolean;
  /** What you did yourself is no news to you. */
  quiet?: (id: string) => boolean;
};

const reviewOf = (pr: PullRequest) =>
  pr.isDraft ? "draft" : pr.conflicting ? "conflicts" : pr.review === "APPROVED" || pr.review === "CHANGES_REQUESTED" ? pr.review : "open";

/** That we can or can't see them says nothing about the pull request. */
const knownChecks = (...prs: PullRequest[]) => prs.every((pr) => pr.checks !== "unknown");

/** Which of the two states a row can show say something else now. */
export function edits(was: WorkItem, now: WorkItem): { state: boolean; checks: boolean } {
  if (was.kind === "pr" && now.kind === "pr")
    return { state: reviewOf(was.pr) !== reviewOf(now.pr), checks: knownChecks(was.pr, now.pr) && was.pr.checks !== now.pr.checks };
  if (was.kind === "alert" && now.kind === "alert") return { state: was.alert.severity !== now.alert.severity, checks: false };
  if (was.kind === "branch" && now.kind === "branch") return { state: was.branch.reason !== now.branch.reason, checks: false };
  return { state: false, checks: false };
}

/** Every push starts the checks again. How they end is news; that they run isn't. */
const underWay = (item: WorkItem) => item.kind === "pr" && (item.pr.checks === "pending" || item.pr.checks === "none");

/** A comment, a label or a new age just updates. */
export function isNews(was: WorkItem, now: WorkItem): boolean {
  const { state, checks } = edits(was, now);
  const started = checks && underWay(now);
  return state || (checks && !started) || (was.home !== now.home && !started);
}

const updatedAt = (i: WorkItem) => (i.kind === "pr" ? i.pr.updatedAt : i.kind === "issue" ? i.issue.updatedAt : undefined);

/** What's different in `lists`, in the order it should be shown: what went, what changed, what came. */
export function compare(seen: Seen, lists: Lists): { seen: Seen; changes: Change[] } {
  const { items, ready, capped, unread, quiet } = lists;
  const next = new Map<string, WorkItem>();
  const [cleared, changed, came]: Change[][] = [[], [], []];
  const there = new Set(items.map((i) => i.id));
  /** The end of a cut-off list: it got here, or left, because others did. */
  const slid = (item: WorkItem) => {
    const at = updatedAt(item);
    return !!at && !!capped?.has(item.home) && items.every((i) => i.id === item.id || i.home !== item.home || (updatedAt(i) ?? "") >= at);
  };

  for (const item of items) {
    if (!ready.has(item.kind)) continue;
    const was = seen.items.get(item.id);
    next.set(item.id, item);
    if (!seen.known.has(item.kind) || quiet?.(item.id)) continue;
    if (!was) {
      if (!slid(item)) came.push({ kind: "new", item });
    } else if (isNews(was, item)) changed.push({ kind: "changed", item, was });
    // Until the checks end, what they said before is what you know.
    else if (edits(was, item).checks) next.set(item.id, was);
  }

  const above = new Map<QueueId, string>();
  for (const [id, item] of seen.items) {
    const after = above.get(item.queue);
    above.set(item.queue, id);
    if (there.has(id) && ready.has(item.kind)) continue;
    if (!ready.has(item.kind) || unread?.(item)) next.set(id, item);
    else if (!quiet?.(id) && !slid(item)) cleared.push({ kind: "cleared", item, after });
  }
  return { seen: { known: new Set([...seen.known, ...ready]), items: next }, changes: [...cleared, ...changed, ...came] };
}

/** The list with what just left it still in its place, for as long as that takes to fold away. */
export function withCleared(visible: WorkItem[], cleared: { item: WorkItem; after?: string }[]): WorkItem[] {
  const out = [...visible];
  for (const { item, after } of cleared) {
    const above = after === undefined ? -1 : out.findIndex((i) => i.id === after);
    const first = out.findIndex((i) => i.queue === item.queue);
    out.splice(above !== -1 ? above + 1 : first !== -1 ? first : out.length, 0, item);
  }
  return out;
}
