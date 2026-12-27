// URL state without a router: the app is the inbox, whose filters are the query string, and the
// Health page. So a view can be bookmarked, shared between tabs and left with Back.

import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";
import { flushSync } from "react-dom";

import { isPriority, isQueue, openLayers, type Filters, type Layer } from "@/lib/workbench";

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

export const HEALTH = "/health";
const onHealth = () => location.pathname === HEALTH;
/** The page on screen, which is behind the URL until `show` has run. */
let page = onHealth();

/** What Esc closes, the last opened at the end. Health lies over the inbox view you left for it. */
let inbox: { filters: Filters; layers: Layer[] } = { filters: {}, layers: [] };
function track() {
  if (onHealth()) return;
  const filters = parseFilters(location.search);
  inbox = { filters, layers: openLayers(inbox.layers, inbox.filters, filters) };
}
track();

/**
 * Renders the URL. Between the inbox and Health the score moves from its place on one to its place on
 * the other (`view-transition-name` in score.tsx and health.tsx). Resolves once the new page is there.
 */
async function show(animate = true): Promise<void> {
  const emit = () => {
    page = onHealth();
    track();
    listeners.forEach((l) => l());
  };
  const turned = page !== onHealth();
  if (!turned || !animate || !document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return emit();
  const transition = document.startViewTransition(() => flushSync(emit));
  // Rejects when another navigation cuts it short, which is fine.
  transition.ready.catch(() => {});
  await transition.updateCallbackDone;
}

// The browser may have animated it already, for a swipe back.
window.addEventListener("popstate", (e) => {
  openInbox();
  void show(!e.hasUAVisualTransition);
});

export async function navigate(href: string): Promise<void> {
  openInbox();
  if (href === `${location.pathname}${location.search}`) return;
  history.pushState(null, "", href);
  await show();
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

/** Closes the view opened last: Health, then a filter at a time, then the inbox itself. */
export function closeView(): void {
  const { filters, layers } = inbox;
  const last = layers.at(-1);
  if (onHealth()) void navigate(filterHref(filters));
  else if (last) void navigate(filterHref({ ...filters, [last]: undefined }));
  else setEmpty(true);
}

export const useOnHealth = () =>
  useSyncExternalStore(
    subscribe,
    () => page,
    () => false,
  );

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
