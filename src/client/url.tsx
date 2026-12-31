// URL state without a router: the app is the inbox, whose filters are the query string, and the
// Health and What changed pages. So a view can be bookmarked, shared between tabs and left with Back.

import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

import { isPriority, isQueue, openLayers, type Filters, type Layer } from "@/lib/workbench";

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

export const HEALTH = "/health";
export const CHANGES = "/changes";
export type Page = typeof HEALTH | typeof CHANGES;
/** The page over the inbox, if any. */
const page = (): Page | undefined => ([HEALTH, CHANGES] as const).find((p) => p === location.pathname);
/** What Esc closes, the last opened at the end. A page lies over the inbox view you left for it. */
let inbox: { filters: Filters; layers: Layer[] } = { filters: {}, layers: [] };
function track() {
  if (page()) return;
  const filters = parseFilters(location.search);
  inbox = { filters, layers: openLayers(inbox.layers, inbox.filters, filters) };
}
track();

/** Renders the URL. */
function show(): void {
  track();
  listeners.forEach((l) => l());
}

window.addEventListener("popstate", () => {
  openInbox();
  show();
});

export async function navigate(href: string): Promise<void> {
  openInbox();
  if (href === `${location.pathname}${location.search}`) return;
  history.pushState(null, "", href);
  show();
}

/** You closed the inbox too, so the middle is empty. Going anywhere, even to where you were, opens it again. */
let empty = false;
const setEmpty = (now: boolean) => {
  if (empty === now) return;
  empty = now;
  listeners.forEach((l) => l());
};
export const openInbox = () => setEmpty(false);
export const useNothingOpen = () =>
  useSyncExternalStore(
    subscribe,
    () => empty,
    () => false,
  );

/** Closes the view opened last: a page, then a filter at a time, then the inbox itself. */
export function closeView(): void {
  const { filters, layers } = inbox;
  const last = layers.at(-1);
  if (page()) void navigate(filterHref(filters));
  else if (last) void navigate(filterHref({ ...filters, [last]: undefined }));
  else setEmpty(true);
}

export const usePage = () => useSyncExternalStore(subscribe, page, () => undefined);

/** The filters in a query string; anything invalid is left out. */
export function parseFilters(search: string): Filters {
  const params = new URLSearchParams(search);
  const repo = params.get("repo");
  const queue = params.get("queue");
  const priority = params.get("priority");
  return {
    repo: repo && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : undefined,
    queue: isQueue(queue) ? queue : undefined,
    priority: isPriority(priority) ? priority : undefined,
    q: params.get("q")?.trim() || undefined,
    all: params.get("show") === "all",
    hideBots: params.get("bots") === "hide",
  };
}

/** A link to these filters. The defaults stay out of the URL. */
export function filterHref({ repo, queue, priority, q, all, hideBots }: Filters): string {
  const params = new URLSearchParams();
  if (repo) params.set("repo", repo);
  if (queue) params.set("queue", queue);
  if (priority) params.set("priority", priority);
  if (q) params.set("q", q);
  if (all) params.set("show", "all");
  if (hideBots) params.set("bots", "hide");
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

export function useFilters(): Filters {
  return parseFilters(
    useSyncExternalStore(
      subscribe,
      () => location.search,
      () => "",
    ),
  );
}

/** Changes some filters and keeps the rest. */
export const setFilters = (change: Partial<Filters>) => navigate(filterHref({ ...parseFilters(location.search), ...change }));

/** An in-app link: a real `<a href>` (so middle-click and copy-link work) that navigates without a reload. */
export function AppLink({ href, onClick, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      {...props}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        void navigate(href);
      }}
    >
      {children}
    </a>
  );
}
