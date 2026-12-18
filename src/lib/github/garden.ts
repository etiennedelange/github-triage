// What Claude in the garden reads from GitHub: a repo's README and description, a failing job's
// log, a repo's labels. Reads only; nothing here writes to GitHub. Workers code: no DOM.

import type { FailingLog, GardenGitHub, RepoFacts } from "@/edge/gardener";

import { GitHubError, rest, type GitHubAuth } from "./http";

/** The most of a README and of a log that goes to Claude. */
const README_CHARS = 6000;
const LOG_LINES = 200;
const LOG_CHARS = 12000;

type RepoJson = {
  full_name: string;
  description: string | null;
  language: string | null;
  topics?: string[];
};
type ReadmeJson = { sha: string; content: string; encoding: string };
type CheckRunsJson = {
  check_runs: {
    id: number;
    name: string;
    conclusion: string | null;
    app?: { slug?: string } | null;
    output?: { title?: string | null; summary?: string | null; text?: string | null };
  }[];
};

const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

/** A log's last lines, without colour codes or the timestamps Actions puts on every line. */
export function logTail(log: string): string {
  const lines = log
    // oxlint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*m/g, "")
    .split("\n")
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, ""))
    .filter((l) => l.trim());
  return lines.slice(-LOG_LINES).join("\n").slice(-LOG_CHARS);
}

async function repoFacts(auth: GitHubAuth, name: string): Promise<RepoFacts | null> {
  const repo = await rest<RepoJson>(auth, `/repos/${name}`);
  const readme = await rest<ReadmeJson>(auth, `/repos/${name}/readme`).catch((err: unknown) => {
    if (err instanceof GitHubError && err.status === 404) return null;
    throw err;
  });
  return {
    name: repo.full_name,
    description: repo.description,
    language: repo.language,
    topics: repo.topics ?? [],
    readme: readme?.encoding === "base64" ? decode(readme.content).slice(0, README_CHARS) : "",
    readmeSha: readme?.sha ?? "none",
  };
}

async function failingLog(auth: GitHubAuth, repo: string, number: number): Promise<FailingLog | null> {
  const pr = await rest<{ head: { sha: string } }>(auth, `/repos/${repo}/pulls/${number}`);
  const sha = pr.head.sha;
  const runs = await rest<CheckRunsJson>(auth, `/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=50`);
  const run = runs.check_runs.find((r) => r.conclusion === "failure" || r.conclusion === "timed_out");
  if (!run) return null;
  let text = [run.output?.title, run.output?.summary, run.output?.text].filter(Boolean).join("\n");
  if (run.app?.slug === "github-actions") {
    // Actions answers with a redirect to the log file.
    const res = await fetch(`${(auth.api ?? "https://api.github.com").replace(/\/$/, "")}/repos/${repo}/actions/jobs/${run.id}/logs`, {
      headers: {
        Authorization: `Bearer ${auth.token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "github-triage",
      },
    });
    if (res.ok) text = await res.text();
  }
  return { sha, job: run.name, text: logTail(text) || "(no log)" };
}

async function labels(auth: GitHubAuth, repo: string): Promise<string[]> {
  const list = await rest<{ name: string }[]>(auth, `/repos/${repo}/labels?per_page=100`);
  return list.map((l) => l.name);
}

/** The garden's GitHub reads, for one token. */
export function gardenGitHub(withAuth: <T>(fn: (auth: GitHubAuth) => Promise<T>) => Promise<T>): GardenGitHub {
  return {
    repo: (name) => withAuth((auth) => repoFacts(auth, name)),
    failingLog: (repo, number) => withAuth((auth) => failingLog(auth, repo, number)),
    labels: (repo) => withAuth((auth) => labels(auth, repo)),
  };
}
