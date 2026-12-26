// URL state without a router: the app is one screen whose only state is `?repo=`, `?view=` and `?show=`.

import { useSyncExternalStore, type AnchorHTMLAttributes } from "react";

import { isStat, type Stat } from "@/lib/board";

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
  history.pushState(null, "", href);
  listeners.forEach((l) => l());
}

/** The `?repo=owner/name` filter, if valid. */
export function useRepoFilter(): string | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(location.search).get("repo"),
    () => null,
  );
  return raw && /^[\w.-]+\/[\w.-]+$/.test(raw) ? raw : undefined;
}

/** `todo`: what to do next, in order. `repos`: the same items laid out by repo. */
export type View = "todo" | "repos";

export function useView(): View {
  return useSyncExternalStore(
    subscribe,
    () => (new URLSearchParams(location.search).get("view") === "repos" ? "repos" : "todo"),
    () => "todo",
  );
}

/** `?show=`: only what needs you for one reason. */
export function useShow(): Stat | undefined {
  const raw = useSyncExternalStore(
    subscribe,
    () => new URLSearchParams(location.search).get("show"),
    () => null,
  );
  return isStat(raw) ? raw : undefined;
}

/** A link to the board; `todo` and no repo are the defaults, so they stay out of the URL. */
export function boardHref({ view = "todo", repo, show }: { view?: View; repo?: string; show?: Stat } = {}): string {
  const params = new URLSearchParams();
  if (view !== "todo") params.set("view", view);
  if (repo) params.set("repo", repo);
  if (show) params.set("show", show);
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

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
