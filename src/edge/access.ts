// Who may hear of a webhook. GitHub sends one for every repo the App is installed on, whoever installed it, so each
// Hub asks GitHub, as its own user, which of those they can read, and drops the rest. Not being sure counts as no.

import { z } from "zod";

import { rest, type GitHubAuth } from "@/lib/github/http";
import type { Snapshot } from "@/lib/snapshot";

/** By ID: a repo's name can change hands. */
export type Access = Snapshot & { installations: number[]; repos: number[] };

/** How long an answer does. Someone who loses access to a repo stops hearing of it within this. */
export const ACCESS_MS = 60_000;

const PAGE = 100;
/** Repos beyond this many per installation count as unreadable: their changes wait for the next reread. */
const PAGES_MAX = 20;

const ids = z.array(z.object({ id: z.number() }));
const installations = z.object({ installations: ids });
const repositories = z.object({ repositories: ids });

/** What this user can read through the App: exactly GitHub's own answer for their token. */
export async function fetchAccess(auth: GitHubAuth): Promise<Access> {
  const fetchedAt = new Date().toISOString();
  const found = installations.parse(await rest(auth, `/user/installations?per_page=${PAGE}`)).installations.map((i) => i.id);
  const repos: number[] = [];
  for (const id of found) {
    for (let page = 1; page <= PAGES_MAX; page++) {
      const batch = repositories.parse(
        await rest(auth, `/user/installations/${id}/repositories?per_page=${PAGE}&page=${page}`),
      ).repositories;
      repos.push(...batch.map((r) => r.id));
      if (batch.length < PAGE) break;
    }
  }
  return { installations: found, repos, fetchedAt };
}

const about = z.object({
  repository: z.object({ id: z.number() }).optional(),
  installation: z.object({ id: z.number() }).optional(),
});

/** These change what you can read, so they're judged on a new answer. */
const MOVES_ACCESS = new Set(["installation", "installation_repositories", "repository"]);
export const movesAccess = (event: string) => MOVES_ACCESS.has(event);

/**
 * Whether the event is about something this user can read. `before`: what they could read until now, which also counts
 * when a repo or an installation goes away, or they would never be told. Those events only remove things and reread lists.
 */
export function mayHear(event: string, payload: unknown, now: Access, before?: Access): boolean {
  const parsed = about.safeParse(payload);
  if (!parsed.success) return false;
  const { repository, installation } = parsed.data;
  const answers = movesAccess(event) && before ? [now, before] : [now];
  // The repo decides: an organization's installation has repos that not every member can read.
  if (repository) return answers.some((a) => a.repos.includes(repository.id));
  if (installation) return answers.some((a) => a.installations.includes(installation.id));
  return false;
}
