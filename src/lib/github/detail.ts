// What the inspector shows about one item beyond its row, read when you select it.
// No env reads: the Hub passes the token.

import { z } from "zod";

import { MERGE_METHODS, type MergeMethod } from "@/lib/actions";
import type { AlertSource } from "@/lib/triage";

import { graphql, rest, type GitHubAuth } from "./http";
import { SCANNERS } from "./security";

// ---------- Pull requests ----------

const CONTEXTS = 100;
const PR_QUERY = `
query PrDetail($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    viewerPermission mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod
    pullRequest(number: $number) {
      body headRefOid headRefName baseRefName changedFiles
      commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: ${CONTEXTS}) { totalCount nodes {
        __typename
        ... on CheckRun { name status conclusion detailsUrl }
        ... on StatusContext { context state targetUrl }
      } } } } } }
    }
  }
}`;

const contextNode = z.discriminatedUnion("__typename", [
  z.object({
    __typename: z.literal("CheckRun"),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
    detailsUrl: z.string().nullable(),
  }),
  z.object({ __typename: z.literal("StatusContext"), context: z.string(), state: z.string(), targetUrl: z.string().nullable() }),
]);
type ContextNode = z.infer<typeof contextNode>;

const prResponse = z.object({
  repository: z.object({
    viewerPermission: z.string().nullable(),
    mergeCommitAllowed: z.boolean(),
    squashMergeAllowed: z.boolean(),
    rebaseMergeAllowed: z.boolean(),
    viewerDefaultMergeMethod: z.enum(["MERGE", "SQUASH", "REBASE"]),
    pullRequest: z.object({
      body: z.string(),
      headRefOid: z.string(),
      headRefName: z.string(),
      baseRefName: z.string(),
      changedFiles: z.number(),
      commits: z.object({
        nodes: z.array(
          z.object({
            commit: z.object({
              statusCheckRollup: z
                // Left out when GitHub hid them.
                .object({ contexts: z.object({ totalCount: z.number(), nodes: z.array(contextNode.nullable()) }).optional() })
                .nullable(),
            }),
          }),
        ),
      }),
    }),
  }),
});

export type CheckOutcome = "passed" | "failed" | "pending";
export type Check = { name: string; outcome: CheckOutcome; url?: string };
/** Undefined counts can't happen: `partial` says there are more checks than were read. */
export type CheckSummary = { total: number; passed: number; failed: number; pending: number; partial: boolean; notable: Check[] };

function toCheck(c: ContextNode): Check {
  if (c.__typename === "StatusContext") {
    const outcome = c.state === "SUCCESS" ? "passed" : c.state === "PENDING" || c.state === "EXPECTED" ? "pending" : "failed";
    return { name: c.context, outcome, url: c.targetUrl ?? undefined };
  }
  // Skipped and neutral checks don't hold a PR back; GitHub counts them as successful.
  const passed = ["SUCCESS", "NEUTRAL", "SKIPPED"].includes(c.conclusion ?? "");
  return { name: c.name, outcome: c.status !== "COMPLETED" ? "pending" : passed ? "passed" : "failed", url: c.detailsUrl ?? undefined };
}

export function summarizeChecks(nodes: (ContextNode | null)[], total: number): CheckSummary {
  const checks = nodes.filter((n) => n !== null).map(toCheck);
  const of = (o: CheckOutcome) => checks.filter((c) => c.outcome === o);
  return {
    total,
    passed: of("passed").length,
    failed: of("failed").length,
    pending: of("pending").length,
    partial: checks.length < total,
    notable: [...of("failed"), ...of("pending")].slice(0, 5),
  };
}

export type DiffFile = { path: string; status: string; additions: number; deletions: number; lines: string[]; cut: boolean };
const fileList = z.array(
  z.object({ filename: z.string(), status: z.string(), additions: z.number(), deletions: z.number(), patch: z.string().optional() }),
);

const PREVIEW_FILES = 3;
const PREVIEW_LINES = 14;

/** The first lines of the files with the most to read: enough to recognise the change, not to review it. */
export function previewFiles(files: z.output<typeof fileList>): DiffFile[] {
  return files
    .filter((f) => f.patch)
    .toSorted((a, b) => Number(isNoise(a.filename)) - Number(isNoise(b.filename)))
    .slice(0, PREVIEW_FILES)
    .map((f) => {
      const lines = f.patch!.split("\n");
      // Start just before the first change instead of on the context above it.
      const from = Math.max(0, lines.findIndex((l) => /^[+-]/.test(l)) - 1);
      const shown = lines.slice(from, from + PREVIEW_LINES).filter((l) => !l.startsWith("@@") && !l.startsWith("\\"));
      return {
        path: f.filename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        lines: shown.map((l) => l.slice(0, 300)),
        cut: lines.length > from + PREVIEW_LINES,
      };
    });
}
const isNoise = (path: string) =>
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|Cargo\.lock|go\.sum|dist\/)|\.(snap|min\.js)$/.test(path);

export type PrDetail = {
  /** Markdown. */
  body: string;
  sha: string;
  head: string;
  base: string;
  files: number;
  /** Null when no checks ran, or GitHub won't show them to this token. */
  checks: CheckSummary | null;
  diff: DiffFile[];
  /** You can push to the repo, so you can merge. */
  canMerge: boolean;
  methods: MergeMethod[];
};

export async function fetchPrDetail(auth: GitHubAuth, repo: string, number: number): Promise<PrDetail> {
  const [owner, name] = repo.split("/");
  const [data, files] = await Promise.all([
    // Partial: checks can be off limits on a repo without the App.
    graphql(auth, PR_QUERY, { owner, name, number }, { partial: true }).then((d) => prResponse.parse(d).repository),
    // The preview is a nicety; without it the rest still shows.
    rest(auth, `/repos/${repo}/pulls/${number}/files?per_page=30`)
      .then((f) => fileList.parse(f))
      .catch(() => []),
  ]);
  const pr = data.pullRequest;
  const contexts = pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts;
  const allowed = { merge: data.mergeCommitAllowed, squash: data.squashMergeAllowed, rebase: data.rebaseMergeAllowed };
  const preferred = data.viewerDefaultMergeMethod.toLowerCase();
  return {
    body: clip(pr.body),
    sha: pr.headRefOid,
    head: pr.headRefName,
    base: pr.baseRefName,
    files: pr.changedFiles,
    checks: contexts && contexts.totalCount > 0 ? summarizeChecks(contexts.nodes, contexts.totalCount) : null,
    diff: previewFiles(files),
    canMerge: ["ADMIN", "MAINTAIN", "WRITE"].includes(data.viewerPermission ?? ""),
    methods: MERGE_METHODS.filter((m) => allowed[m]).toSorted((a, b) => Number(b === preferred) - Number(a === preferred)),
  };
}

const clip = (text: string, max = 20_000) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

// ---------- Issues ----------

/** `body`: Markdown. */
export type IssueDetail = { body: string };

export async function fetchIssueDetail(auth: GitHubAuth, repo: string, number: number): Promise<IssueDetail> {
  const [owner, name] = repo.split("/");
  const data = await graphql(
    auth,
    `
      query IssueDetail($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          issue(number: $number) {
            body
          }
        }
      }
    `,
    { owner, name, number },
  );
  const parsed = z.object({ repository: z.object({ issue: z.object({ body: z.string() }) }) }).parse(data);
  return { body: clip(parsed.repository.issue.body) };
}

// ---------- Security alerts ----------

export type AlertDetail = { description: string; path?: string; affected?: string; fixedIn?: string; id?: string; validity?: string };

const dependabotDetail = z
  .object({
    dependency: z.object({ manifest_path: z.string().nullish() }),
    security_advisory: z.object({ description: z.string().nullish(), ghsa_id: z.string().nullish(), cve_id: z.string().nullish() }),
    security_vulnerability: z.object({
      vulnerable_version_range: z.string().nullish(),
      first_patched_version: z.object({ identifier: z.string() }).nullish(),
    }),
  })
  .transform((a) => ({
    description: a.security_advisory.description ?? "",
    path: a.dependency.manifest_path,
    affected: a.security_vulnerability.vulnerable_version_range,
    fixedIn: a.security_vulnerability.first_patched_version?.identifier,
    id: a.security_advisory.cve_id ?? a.security_advisory.ghsa_id,
  }));
const codeDetail = z
  .object({
    rule: z.object({ id: z.string().nullish(), full_description: z.string().nullish() }),
    most_recent_instance: z
      .object({
        message: z.object({ text: z.string().nullish() }).nullish(),
        location: z.object({ path: z.string().nullish(), start_line: z.number().nullish() }).nullish(),
      })
      .nullish(),
  })
  .transform((a) => {
    const at = a.most_recent_instance?.location;
    return {
      description: a.most_recent_instance?.message?.text ?? a.rule.full_description ?? "",
      path: at?.path && at.start_line ? `${at.path}:${at.start_line}` : at?.path,
      id: a.rule.id,
    };
  });
const secretDetail = z.object({ validity: z.string().nullish() }).transform((a) => ({ description: "", validity: a.validity }));
const locations = z.array(z.object({ details: z.object({ path: z.string().nullish(), start_line: z.number().nullish() }) }));

export async function fetchAlertDetail(auth: GitHubAuth, repo: string, source: AlertSource, number: number): Promise<AlertDetail> {
  const path = `/repos/${repo}/${SCANNERS[source].path}/${number}`;
  const raw = await rest(auth, path);
  let detail: { [K in keyof AlertDetail]?: AlertDetail[K] | null };
  if (source === "secret-scanning") {
    // Where it leaked; never the secret itself, which GitHub sends in `raw`.
    const found = await rest(auth, `${path}/locations?per_page=1`)
      .then((l) => locations.parse(l)[0]?.details)
      .catch(() => undefined);
    detail = {
      ...secretDetail.parse(raw),
      path: found?.path ? `${found.path}${found.start_line ? `:${found.start_line}` : ""}` : undefined,
    };
  } else {
    detail = (source === "dependabot" ? dependabotDetail : codeDetail).parse(raw);
  }
  return {
    description: clip(detail.description ?? ""),
    path: detail.path ?? undefined,
    affected: detail.affected ?? undefined,
    fixedIn: detail.fixedIn ?? undefined,
    id: detail.id ?? undefined,
    validity: detail.validity ?? undefined,
  };
}
