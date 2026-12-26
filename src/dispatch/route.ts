// Hash routes (#inbox, #inbox-failing), so the build also works as one file with no server.

import { useSyncExternalStore } from "react";

import { isInboxView, type InboxView } from "./domain/triage";

export const PAGES = {
  home: "Home",
  workbench: "Workbench",
  inbox: "Inbox",
  reviews: "Reviews",
  "my-work": "My work",
  security: "Security",
  repositories: "Repositories",
  activity: "Activity",
} as const;
export type Page = keyof typeof PAGES;
export type Route = { page: Page; inbox: InboxView };

export function parseRoute(hash: string): Route {
  const name = hash.replace(/^#/, "");
  if (name.startsWith("inbox-")) {
    const view = name.slice(6);
    return { page: "inbox", inbox: isInboxView(view) ? view : "all" };
  }
  return { page: name in PAGES ? (name as Page) : "home", inbox: "all" };
}

const subscribe = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
export const useRoute = () => parseRoute(useSyncExternalStore(subscribe, () => location.hash));
export const go = (to: string) => void (location.hash = to);
