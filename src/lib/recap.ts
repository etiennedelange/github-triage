// What changed in your repos over a period, and what in it could be unsafe. Pure; shared by the Hub and the browser.
// GitHub's facts and the fixed rules below stand on their own. Claude's review adds to them and can never remove a flag.

import { z } from "zod";

import type { ChecksState, Severity } from "./triage";
import type { WorkflowRun } from "./workflows";

export const PERIODS = [1, 7, 30] as const;
export type Period = (typeof PERIODS)[number];

/** `danger`: could be unsafe as it stands. `check`: often fine, but someone should have meant it. */
export type FlagLevel = "danger" | "check";
export type Flag = { level: FlagLevel; title: string; why?: string; path?: string; url?: string; by: "rule" | "claude" };

/** A merged pull request, or a commit pushed without one. */
export type Change = {
  title: string;
  url: string;
  number?: number;
  author: string;
  at: string;
  /** It says it fixes a vulnerability, in its title or labels. */
  security: boolean;
};

export type CiFailure = {
  workflow: string;
  branch: string;
  url: string;
  /** Failed runs in a row, until it passed. */
  times: number;
  at: string;
  /** Which jobs and steps failed, for the last of those runs. */
  failed: string[];
  /** The next run that passed. Missing: none has. */
  fix?: { how: "rerun" | "commit"; title: string; url: string; at: string };
};

export type AlertChange = {
  what: "opened" | "fixed" | "dismissed";
  title: string;
  package: string;
  severity: Severity;
  url: string;
  at: string;
};

export type Review =
  | { state: "running"; session: string; startedAt: string }
  | { state: "done"; summary: string }
  /** Not reviewed, and why: said on the page, so it never reads as an all-clear. */
  | { state: "none"; reason: string };

export type RepoRecap = {
  repo: string;
  /** The whole period as one diff on GitHub. */
  url?: string;
  commits: number;
  additions: number;
  deletions: number;
  /** The latest `CHANGES_KEPT`; `changesInAll` counts the rest too. */
  changes: Change[];
  changesInAll: number;
  flags: Flag[];
  failures: CiFailure[];
  alerts: AlertChange[];
  /** What GitHub didn't show, in words. */
  unread: string[];
  review?: Review;
};

export type Recap = {
  days: Period;
  since: string;
  until: string;
  state: "collecting" | "reviewing" | "done";
  /** Repos read so far, of `total`. */
  read: number;
  total: number;
  /** Only those where something happened, or that couldn't be read. */
  repos: RepoRecap[];
  /** It stopped early, and why. */
  stopped?: string;
};

/** Which parts of Claude's set-up are there (README). It reviews nothing until all are. */
export type ClaudeSetup = { agent: boolean; environment: boolean; signIn: boolean };

/** One being made. `queue`: its repos in the order they're read. `done`: those read, which needn't be the first ones. */
export type Making = { days: Period; queue: string[]; reading: string[]; done: string[] };

/** Repos read at the same time: about ten requests each. */
export const RECAP_AT_ONCE = 3;
export const CHANGES_KEPT = 40;

// ---------- Rules on the diff ----------

export type DiffFile = { filename: string; status: string; additions: number; deletions: number; patch?: string };

type LineRule = { level: FlagLevel; title: string; why: string; where: (path: string) => boolean; line: RegExp };

const isWorkflow = (p: string) => /^\.github\/(workflows|actions)\/.+\.ya?ml$/.test(p);
const isTest = (p: string) => /(^|\/)(tests?|__tests__|e2e|spec|fixtures|mocks?)\/|\.(test|spec)\.\w+$|_test\.\w+$/i.test(p);
const isDoc = (p: string) => /\.(md|mdx|txt|rst)$/i.test(p);
const isManifest = (p: string) => /(^|\/)package\.json$/.test(p);
/** Written by tools: too long to review, and the manifest beside it says what was meant. */
const isLockfile = (p: string) =>
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|go\.sum|composer\.lock|Gemfile\.lock)$/.test(
    p,
  );
export const isGenerated = (p: string) =>
  isLockfile(p) || /(^|\/)(dist|build|vendor|node_modules)\/|\.min\.(js|css)$|\.(map|snap|svg)$|\.gen\.\w+$/.test(p);
const isCode = (p: string) => !isDoc(p) && !isTest(p) && !isGenerated(p);

/** Known shapes of live credentials. Also what is masked before a diff goes to Claude. */
const SECRET =
  /AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|sk-ant-[\w-]{20,}|sk_live_[A-Za-z0-9]{16,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

const LINE_RULES: LineRule[] = [
  {
    level: "danger",
    title: "Looks like a secret",
    why: "Anyone who can read the repo can use it. Revoke it: removing the line isn't enough.",
    where: () => true,
    line: SECRET,
  },
  {
    level: "danger",
    title: "Invisible direction-changing characters",
    why: "They make code read differently from how it runs.",
    where: () => true,
    line: /[\u202A-\u202E\u2066-\u2069]/,
  },
  {
    level: "danger",
    title: "Workflow runs with secrets for outside pull requests",
    why: "pull_request_target gives a stranger's pull request your repo's token.",
    where: isWorkflow,
    line: /\bpull_request_target\b/,
  },
  {
    level: "danger",
    title: "Workflow puts outside text into a script",
    why: "A pull request or issue title can then run commands.",
    where: isWorkflow,
    line: /\$\{\{\s*github\.(head_ref|event\.(issue|pull_request|comment|review|discussion|head_commit)\.(title|body|message|head\.(ref|label)))/,
  },
  {
    level: "danger",
    title: "Workflow may write to everything",
    why: "It has every permission its token can have.",
    where: isWorkflow,
    line: /permissions:\s*write-all/,
  },
  {
    level: "check",
    title: "Action not pinned to a commit",
    why: "Its owner can change what runs without a change here.",
    where: isWorkflow,
    line: /uses:\s*["']?(?!\.\/|docker:|actions\/|github\/)[\w.-]+\/[\w./-]+@(?![0-9a-f]{40}\b)/,
  },
  {
    level: "danger",
    title: "Certificate checks switched off",
    why: "Anyone on the network can then read or change the traffic.",
    where: isCode,
    line: /rejectUnauthorized["']?\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED|verify\s*=\s*False|InsecureSkipVerify:\s*true|strict-ssl\s*=\s*false/,
  },
  {
    level: "check",
    title: "Runs a downloaded script",
    why: "Whoever controls that address decides what runs.",
    where: (p) => !isDoc(p) && !isTest(p),
    line: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/,
  },
  {
    level: "check",
    title: "Runs text as code",
    why: "Unsafe if any of that text comes from outside.",
    where: isCode,
    line: /\beval\s*\(|\bnew Function\s*\(/,
  },
  {
    level: "check",
    title: "Writes unescaped HTML",
    why: "Unsafe if any of it comes from outside.",
    where: isCode,
    line: /dangerouslySetInnerHTML|\.innerHTML\s*=/,
  },
  {
    level: "danger",
    title: "Package from outside the registry",
    why: "A link can point at something else tomorrow.",
    where: isManifest,
    line: /^\s*"(?!(?:url|homepage|repository|bugs|funding|\$schema)")[^"]+":\s*"(git[+:@]|https?:|github:)/,
  },
  {
    level: "check",
    title: "Script that runs on install",
    why: "It runs on every machine that installs this, before anyone looks.",
    where: isManifest,
    line: /^\s*"(preinstall|install|postinstall|prepare)":/,
  },
  {
    level: "check",
    title: "Test switched off",
    why: "What it guarded is no longer checked.",
    where: isTest,
    line: /\b(it|test|describe)\.(skip|todo)\b|\bxit\(|@pytest\.mark\.skip/,
  },
];

const INSTALL_GUARD = /blockExoticSubdeps|strictDepBuilds|minimumReleaseAge:|trustPolicy:|ignore-scripts/;
/** `"name": "1.2.3"`, and not a script or a setting. */
const DEPENDENCY = /^\s*"((?:@[\w.-]+\/)?[\w.-]+)":\s*"(?:[\^~<>=]*\d|workspace:|catalog:|npm:)/;
/** In package.json, but not packages. */
const NOT_PACKAGES = new Set(["version", "node", "npm", "pnpm", "yarn"]);

const linesOf = (patch: string, sign: "+" | "-") => patch.split("\n").flatMap((l) => (l.startsWith(sign) ? [l.slice(1)] : []));

/** What the rules find in a diff: one flag per rule and file, however often it's there. */
export function flagsIn(files: DiffFile[], urlOf: (path: string) => string): Flag[] {
  const flags: Flag[] = [];
  for (const { filename: path, status, patch = "" } of files) {
    const flag = (level: FlagLevel, title: string, why: string) => flags.push({ level, title, why, path, url: urlOf(path), by: "rule" });
    if (status === "removed") {
      if (isTest(path)) flag("check", "Test deleted", "What it guarded is no longer checked.");
      continue;
    }
    if (status === "added" && /(^|\/)\.env(\.(?!example|sample|template)[\w-]+)?$/.test(path))
      flag("danger", "Environment file added", "These usually hold secrets.");
    const added = linesOf(patch, "+");
    const removed = linesOf(patch, "-");
    for (const rule of LINE_RULES) if (rule.where(path) && added.some((l) => rule.line.test(l))) flag(rule.level, rule.title, rule.why);
    if (!isDoc(path) && !isGenerated(path) && removed.some((l) => INSTALL_GUARD.test(l)))
      flag("check", "Install protection changed", "It keeps new or tampered packages out.");
    if (isManifest(path)) {
      const names = (lines: string[]) => new Set(lines.flatMap((l) => l.match(DEPENDENCY)?.[1] ?? []));
      const before = names(removed);
      const fresh = [...names(added)].filter((n) => !before.has(n) && !NOT_PACKAGES.has(n));
      if (fresh.length)
        flag(
          "check",
          `New ${fresh.length === 1 ? "package" : "packages"}: ${fresh.join(", ")}`,
          "Each runs with the same access as your own code.",
        );
    }
  }
  return flags;
}

/**
 * Files that changed but came without their lines, so no rule could look: too large, or binary. Lockfiles are left out,
 * being nearly always too large and never the whole story.
 */
export const withoutLines = (files: DiffFile[]): string[] =>
  files
    .filter((f) => f.patch === undefined && f.status !== "removed" && !isLockfile(f.filename))
    // Only moved.
    .filter((f) => f.status !== "renamed" || f.additions + f.deletions > 0)
    .map((f) => f.filename);

const LEVELS: FlagLevel[] = ["danger", "check"];
export const sortFlags = <T extends Flag>(flags: T[]): T[] => flags.toSorted((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));

// ---------- Commits ----------

export type Commit = {
  oid: string;
  title: string;
  url: string;
  at: string;
  author: string;
  signed: boolean;
  checks: ChecksState;
  pr?: { number: number; title: string; url: string; labels: string[] };
};

/**
 * Where the default branch stood before the first of these commits, following first parents from its head. By date alone
 * you can land on a merged branch's commit, and then that whole branch is missing from the diff.
 * `parents`: the first parent of every commit in the period; undefined for the very first commit of a repo.
 */
export function baseOf(head: string, parents: ReadonlyMap<string, string | undefined>): string | undefined {
  let at: string | undefined = head;
  while (at && parents.has(at)) at = parents.get(at);
  return at;
}

const SECURITY_WORDS = /\b(CVE-\d|GHSA-|security|vulnerabilit|XSS|SSRF|CSRF)/i;

/** One line per pull request, however many commits it had. */
export function changesFrom(commits: Commit[]): Change[] {
  const seen = new Set<number>();
  return commits.flatMap((c): Change[] => {
    if (c.pr && seen.has(c.pr.number)) return [];
    if (c.pr) seen.add(c.pr.number);
    const { title, url } = c.pr ?? c;
    const security = SECURITY_WORDS.test(title) || !!c.pr?.labels.some((l) => /security/i.test(l));
    return [{ title, url, number: c.pr?.number, author: c.author, at: c.at, security }];
  });
}

/** How it got in, whatever is in it. */
export function flagsOfCommits(commits: Commit[], compareUrl: string): Flag[] {
  const flags: Flag[] = [];
  const count = (which: Commit[], what: string, why: string) => {
    if (!which.length) return;
    const one = which.length === 1;
    flags.push({
      level: "check",
      title: `${which.length} ${one ? "commit" : "commits"} ${what}`,
      why,
      url: one ? which[0].url : compareUrl,
      by: "rule",
    });
  };
  count(
    commits.filter((c) => !c.pr),
    "pushed without a pull request",
    "Nothing reviewed or tested it first.",
  );
  count(
    commits.filter((c) => !c.signed),
    "without a valid signature",
    "GitHub can't confirm who made it.",
  );
  count(
    commits.filter((c) => c.checks === "failing"),
    "on the default branch with failing checks",
    "It went in, or stayed in, broken.",
  );
  return flags;
}

// ---------- CI ----------

export type RecapRun = WorkflowRun & {
  /** Runs that answer for each other, given the same branch. */ group: string;
  sha: string;
  /** It passed, but the attempt before this one failed. GitHub's list only shows the latest. */
  failedBefore?: boolean;
  commit: string;
};

/**
 * Each stretch of failures of a workflow on a branch, and the next run that passed. That commit is where it
 * passed again, which is what GitHub can say; whether it was the cause is for the diff to tell.
 */
export function ciFailures(runs: RecapRun[]): (CiFailure & { run: RecapRun })[] {
  const groups = Map.groupBy(
    runs.filter((r) => r.state === "failed" || r.state === "passed"),
    (r) => `${r.group} ${r.branch}`,
  );
  const out: (CiFailure & { run: RecapRun })[] = [];
  for (const group of groups.values()) {
    let failing: RecapRun[] = [];
    const close = (passed?: RecapRun) => {
      const last = failing.at(-1);
      if (!last) return;
      const rerun = passed?.sha === last.sha;
      out.push({
        run: last,
        workflow: last.name,
        branch: last.branch ?? last.subject,
        url: last.url,
        times: failing.length,
        at: last.startedAt,
        failed: [],
        fix: passed && {
          how: rerun ? "rerun" : "commit",
          title: rerun ? "Run again, same commit" : passed.commit,
          url: passed.url,
          at: passed.updatedAt,
        },
      });
      failing = [];
    };
    for (const run of group.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt))) {
      if (run.state === "failed" || run.failedBefore) failing.push(run);
      if (run.state === "passed") close(run);
    }
    close();
  }
  return out.toSorted((a, b) => Number(!!a.fix) - Number(!!b.fix) || b.at.localeCompare(a.at));
}

// ---------- Claude's review ----------

/** What the agent sends back through its one tool (agents/recap-reviewer.md). Checked here: it has read text strangers wrote. */
export const submittedReview = z.object({
  summary: z.string().trim().min(1).max(2_000),
  concerns: z
    .array(
      z.object({
        level: z.enum(["danger", "check"]),
        title: z.string().trim().min(1).max(200),
        why: z.string().trim().max(1_000),
        path: z.string().max(500).optional(),
      }),
    )
    .max(20),
});
export type SubmittedReview = z.infer<typeof submittedReview>;

/** Only links to files that really changed: a path the agent made up, or was told to, gets none. */
export const flagsOfReview = (review: SubmittedReview, paths: ReadonlySet<string>, urlOf: (path: string) => string): Flag[] =>
  review.concerns.map(({ path, ...c }) => ({ ...c, by: "claude", ...(path && paths.has(path) ? { path, url: urlOf(path) } : {}) }));

/** One message to a session holds at most 262,144 characters. */
const BRIEF_CHARS = 200_000;

/** Riskiest first, so what doesn't fit is what matters least. */
const rank = (p: string) =>
  isWorkflow(p) ? 0 : isManifest(p) || /(^|\/)(\.npmrc|Dockerfile|wrangler\.\w+)$/.test(p) ? 1 : isTest(p) ? 3 : isDoc(p) ? 4 : 2;

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g;
/** The key's lines too, not just the one that says what it is. */
const mask = (text: string) => text.replace(PRIVATE_KEY, "[secret removed]").replace(new RegExp(SECRET, "g"), "[secret removed]");
const isEnvFile = (p: string) => /(^|\/)\.(env|dev\.vars)(\.[\w-]+)?$/.test(p);

/** What Claude is asked to review for one repo, and which files didn't fit or had no diff. */
export function briefFor(recap: RepoRecap, files: DiffFile[], max = BRIEF_CHARS): { text: string; left: string[] } {
  const left: string[] = [];
  const list = (title: string, lines: string[]) => (lines.length ? `## ${title}\n${lines.map((l) => `- ${l}`).join("\n")}\n` : "");
  const facts = [
    `# ${recap.repo}`,
    list(
      "Merged",
      recap.changes.map((c) => `${c.number ? `#${c.number} ` : ""}${c.title} (${c.author})${c.security ? " [security]" : ""}`),
    ),
    list(
      "Failed CI",
      recap.failures.map(
        (f) =>
          `${f.workflow} on ${f.branch}, ${f.times}x${f.failed.length ? `, in ${f.failed.join("; ")}` : ""}. ${f.fix ? `Passed again after: ${f.fix.title}` : "Hasn't passed since"}`,
      ),
    ),
    list(
      "Dependabot alerts",
      recap.alerts.map((a) => `${a.what}: ${a.package}, ${a.title} (${a.severity})`),
    ),
    list(
      "Already flagged by fixed rules",
      recap.flags.map((f) => `${f.title}${f.path ? ` in ${f.path}` : ""}`),
    ),
  ].join("\n");
  const parts = [mask(facts), "\n## Diff\n"];
  let size = parts.join("").length;
  for (const f of files.toSorted((a, b) => rank(a.filename) - rank(b.filename))) {
    if (isGenerated(f.filename)) continue;
    const part = `\n### ${f.filename} (${f.status}, +${f.additions} -${f.deletions})\n${mask(f.patch ?? "")}\n`;
    if (!f.patch || isEnvFile(f.filename) || size + part.length > max) left.push(f.filename);
    else {
      parts.push(part);
      size += part.length;
    }
  }
  if (left.length) parts.push(`\nChanged but not shown to you:\n${left.slice(0, 200).join("\n")}\n`);
  return { text: parts.join(""), left };
}
