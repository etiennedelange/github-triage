// What the board's two views have in common.

import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

import type { Action, RepoLoad } from "@/lib/board";
import type { Failure } from "@/lib/github/result";

/** A list that has its own request: what it holds, or why it can't say yet. */
export type Loaded<T> = { state: "pending" } | { state: "ok"; data: T } | { state: "failed"; error: Failure; retry: () => void };

type Query<T> = {
  data?: { ok: true; data: T } | { ok: false; error: Failure };
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
};

export function loaded<T>(q: Query<T>): Loaded<T> {
  const retry = () => void q.refetch();
  if (q.data?.ok) return { state: "ok", data: q.data.data };
  if (q.data) return { state: "failed", error: q.data.error, retry };
  if (q.isError) return { state: "failed", error: { kind: "unexpected", message: q.error?.message ?? "Request failed" }, retry };
  return { state: "pending" };
}

/** For a row's `key` and glow. */
export type RowNews = {
  /**
   * Changes with each live update, and again when you come back to a tab that got the update
   * while hidden, so the row's flash replays where you can see it.
   */
  key: (url: string) => string;
  isNew: (url: string) => boolean;
};

/** GitHub holds more of these than the board fetched. */
export type Truncated = { shown: number; total: number; href: string };

export const ACTION_LABEL: Record<Action, { verb: string; what: string }> = {
  secure: { verb: "Secure", what: "Security alerts" },
  fix: { verb: "Fix", what: "Your pull requests" },
  review: { verb: "Review", what: "Someone is waiting" },
  merge: { verb: "Merge", what: "Ready to go" },
  work: { verb: "Work on", what: "Assigned to you" },
};

/** Open items on a repo that no list here holds (Dependabot's older PRs, mostly), with where to see them. */
export function Unlisted({ repo, unlisted: { prs, issues } }: Pick<RepoLoad, "repo" | "unlisted">) {
  const link = (n: number, one: string, path: string) =>
    n > 0 && (
      <a
        href={`https://github.com/${repo}/${path}`}
        target="_blank"
        rel="noreferrer"
        className="block w-fit underline underline-offset-4 hover:text-foreground"
      >
        {n} more {one}
        {n > 1 && "s"} on GitHub
      </a>
    );
  return (
    <>
      {link(prs, "pull request", "pulls")}
      {link(issues, "issue", "issues")}
    </>
  );
}

/** A group or list with what the layout needs to know to balance the columns. */
export type BoardSection = { id: string; later: boolean; rows: number; node: ReactNode };

export type More = Record<"review" | "mine" | "assigned" | "incoming" | "untriaged", Truncated | undefined>;

export function MoreOnGitHub({ more, what }: { more?: Truncated; what: string }) {
  if (!more) return null;
  return (
    <p className="text-muted-foreground">
      Showing {more.shown} of {more.total} {what}.{" "}
      <a
        href={more.href}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground"
      >
        See all on GitHub <ExternalLink aria-hidden className="size-3" />
      </a>
    </p>
  );
}
