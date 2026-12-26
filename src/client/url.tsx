// URL state without a router: the app is one screen, and its filters are the query string, so a
// filtered view can be bookmarked, shared between tabs and left with Back.

import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

import { isPriority, isQueue, type Filters } from "@/lib/workbench";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

export function navigate(href: string) {
  if (href === `${location.pathname}${location.search}`) return;
  history.pushState(null, "", href);
  listeners.forEach((l) => l());
}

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
        navigate(href);
      }}
    >
      {children}
    </a>
  );
}
