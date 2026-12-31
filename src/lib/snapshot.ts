// What the Hub stores of GitHub's answers, and when a stored one will do. Pure; shared with the
// browser, which shows a stored snapshot while it waits for a new one.

import { GitHubError } from "./github/http";
import { MissingTokenError, toFailure, type Failure, type Result } from "./github/result";

export type Snapshot = {
  /** When GitHub was asked; anything it reported later isn't in here. */
  fetchedAt: string;
  /** Why this is the last good snapshot instead of a new one: GitHub failed just now. */
  stale?: Failure;
  /** The stored snapshot, sent to show at once: it's out of date and the browser asks for a new one next. */
  outdated?: true;
};

/** Whether a stored snapshot can be served as current. A change GitHub reported since it was fetched ends that. */
export function isFresh(snapshot: Snapshot, maxAgeMs: number, changedAt = 0, now = Date.now()): boolean {
  const at = Date.parse(snapshot.fetchedAt);
  return now - at < maxAgeMs && at > changedAt;
}

/** The last good snapshot, marked with why it's old. Being signed out is for you to fix, so that still throws. */
export function lastGood<T extends Snapshot>(snapshot: T | undefined, err: unknown): T {
  if (!snapshot || err instanceof MissingTokenError || (err instanceof GitHubError && err.status === 401)) throw err;
  return { ...snapshot, stale: toFailure(err) };
}

/** Of two snapshots, the one GitHub was asked for last, so a slow answer can't replace a newer one. */
export function newest<T extends Snapshot>(current: Result<T> | undefined, next: Result<T>): Result<T> {
  return current?.ok && next.ok && Date.parse(current.data.fetchedAt) > Date.parse(next.data.fetchedAt) ? current : next;
}
