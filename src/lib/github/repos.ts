// Your repos, most recently pushed first: what the board lists, and where to look for old branches.

import { z } from "zod";

import { graphql, type GitHubAuth } from "./http";

/**
 * Up to `max` (100 at most) repos of `owners` (you plus TRIAGE_OWNERS), without forks and archived
 * ones. `partial`: keep the repos when GitHub refuses a field on some of them. `fields` is what to select besides the name, and `node` parses it; `name` is for the logs.
 */
export async function fetchOwnRepos<T extends z.ZodType<{ nameWithOwner: string }>>(
  auth: GitHubAuth,
  { name, fields, node, owners, max, partial }: { name: string; fields: string; node: T; owners: string[]; max: number; partial?: boolean },
): Promise<z.output<T>[]> {
  const wanted = new Set(owners.map((o) => o.toLowerCase()));
  const query = `
query ${name}($repos: Int!, $affiliations: [RepositoryAffiliation]) {
  viewer {
    repositories(ownerAffiliations: $affiliations, isFork: false, isArchived: false, first: $repos, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes { nameWithOwner ${fields} }
    }
  }
}`;
  const response = z.object({ viewer: z.object({ repositories: z.object({ nodes: z.array(node.nullable()) }) }) });
  const { viewer } = response.parse(
    await graphql(
      auth,
      query,
      {
        repos: Math.min(max, 100),
        affiliations: wanted.size > 1 ? ["OWNER", "ORGANIZATION_MEMBER"] : ["OWNER"],
      },
      { partial },
    ),
  );
  return viewer.repositories.nodes.filter((r) => r !== null && wanted.has(r.nameWithOwner.split("/")[0].toLowerCase())) as z.output<T>[];
}
