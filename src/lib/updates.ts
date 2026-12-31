// Which of Dependabot's pull requests can be merged without reading them. The facts come from
// github/updates.ts; everything that decides is here, pure and tested. The Worker asks again right
// before it merges, so what the browser believes never decides.

import type { MergeMethod } from "./actions";
import type { ItemOf, WorkItem } from "./workbench";

export type UpdateSize = "major" | "minor" | "patch";
/** `size` is null when Dependabot doesn't say, and its text doesn't either. */
export type Update = { name: string; version: string; size: UpdateSize | null };

const DEPENDABOT = /^dependabot(\[bot\])?$/;

/** Worth asking about: what the list already knows is in order. */
export const updateCandidates = (items: Iterable<WorkItem>): ItemOf<"pr">[] =>
  [...items].filter(
    (i): i is ItemOf<"pr"> =>
      i.kind === "pr" && i.queue === "incoming" && DEPENDABOT.test(i.pr.author) && i.pr.checks === "passing" && !i.pr.isDraft,
  );

const unquote = (s: string) => s.trim().replace(/^(["'])(.*)\1$/, "$2");

/** The size of "from 1.2.3 to 1.3.0" in Dependabot's words, for indirect packages it gives no type for. */
function sizeInText(message: string, name: string): UpdateSize | null {
  const line = message
    .split("\n")
    .find((l) => /^(Updates|Bumps) /.test(l) && (l.includes(`\`${name}\``) || l.includes(`[${name}]`) || l.includes(` ${name} `)));
  const found = line?.match(/ from v?(\d+)\.(\d+)\S* to v?(\d+)\.(\d+)/);
  if (!found) return null;
  const [, major, minor, toMajor, toMinor] = found;
  return major !== toMajor ? "major" : minor !== toMinor ? "minor" : "patch";
}

/** What a commit of Dependabot's updates, from the list it ends its message with. */
export function parseUpdates(message: string): Update[] {
  const list = message.match(/^updated-dependencies:\n([\s\S]*?)^\.\.\.$/m)?.[1];
  if (!list) return [];
  return list
    .split(/^- (?=dependency-name:)/m)
    .slice(1)
    .map((entry) => {
      const field = (key: string) => unquote(entry.match(new RegExp(`^\\s*${key}:(.*)$`, "m"))?.[1] ?? "");
      const name = field("dependency-name");
      const type = field("update-type").match(/^version-update:semver-(major|minor|patch)$/)?.[1] as UpdateSize | undefined;
      return { name, version: field("dependency-version"), size: type ?? sizeInText(message, name) };
    });
}

export type UpdateCommit = {
  /** GitHub's login for the author, with "[bot]". */
  author: string | null;
  /** GitHub vouches for the signature. */
  verified: boolean;
  parents: number;
  message: string;
};

export type UpdateFacts = {
  viewer: string;
  author: string;
  open: boolean;
  draft: boolean;
  sha: string;
  /** GitHub's own word on merging: clean, blocked, behind, dirty, unstable, unknown. */
  mergeState: string;
  commits: UpdateCommit[];
  /** There are more commits than were read. */
  moreCommits: boolean;
  checks: { passed: number; other: number };
  /** Packages it brings in with a known vulnerability the old ones didn't have. Null: couldn't be checked. */
  vulnerable: string[] | null;
  /** Dependabot has a commit on the base branch that this one's checks ran without. */
  otherUpdateMerged: boolean;
  /** Your role in the repo lets you merge. */
  canPush: boolean;
  /** The app, or its token, has write access to Contents as far as GitHub shows. */
  canWrite: boolean;
  methods: MergeMethod[];
};

/** One line of the checklist the dialog shows. */
export type UpdateRule = { state: "pass" | "refresh" | "held"; text: string };

export type UpdateVerdict = {
  /** `refresh`: fine, but its checks have to run again on top of what was merged since. */
  state: "safe" | "refresh" | "held";
  /** Why it isn't safe: the first rule that stopped it. */
  reason?: string;
  /** Every rule and how it went, in order. The verdict is made from these and nothing else. */
  rules: UpdateRule[];
  sha: string;
  updates: Update[];
  passed: number;
  method?: MergeMethod;
  /** Someone besides Dependabot committed to it, so Dependabot won't redo it. */
  edited: boolean;
  /** The app has no write access to Contents, so it can only show you this. */
  readOnly: boolean;
};

const names = (list: string[]) => (list.length > 3 ? `${list.slice(0, 3).join(", ")} and ${list.length - 3} more` : list.join(", "));

const pass = (text: string): UpdateRule => ({ state: "pass", text });
const refresh = (text: string): UpdateRule => ({ state: "refresh", text });
const held = (text: string): UpdateRule => ({ state: "held", text });

function origin(f: UpdateFacts): UpdateRule {
  if (!DEPENDABOT.test(f.author)) return held("It isn't Dependabot's.");
  if (!f.open) return held("It's already closed.");
  if (f.draft) return held("It's a draft.");
  return pass("Opened by Dependabot.");
}

const access = (f: UpdateFacts) =>
  f.canPush && f.methods.length ? pass("You can merge in this repo.") : held("You can't merge in this repo.");

function signatures(f: UpdateFacts): UpdateRule {
  if (f.moreCommits || !f.commits.some((c) => c.author === "dependabot[bot]")) return held("Its commits couldn't all be read.");
  if (f.commits.some((c) => !c.verified)) return held("It has a commit GitHub can't verify.");
  return pass("Every commit has a signature GitHub verified.");
}

/** A workflow of yours may repair it, and you may bring it up to date. Anything else is new code to read. */
function authors(f: UpdateFacts): UpdateRule {
  const stranger = f.commits.find(
    (c) =>
      c.author !== "dependabot[bot]" &&
      c.author !== "github-actions[bot]" &&
      !(c.parents === 2 && c.author?.toLowerCase() === f.viewer.toLowerCase()),
  );
  return stranger ? held(`${stranger.author ?? "Someone"} added a commit to it.`) : pass("Nobody else added code to it.");
}

function size(updates: Update[]): UpdateRule {
  if (!updates.length) return held("It doesn't say what it updates.");
  const of = (size: UpdateSize | null) => updates.filter((u) => u.size === size).map((u) => u.name);
  if (of("major").length) return held(`Major version: ${names(of("major"))}.`);
  if (of(null).length) return held(`It doesn't say how big the change is: ${names(of(null))}.`);
  if (updates.length === 1) return pass(`A ${updates[0].size} version.`);
  return pass(`${updates.length} updates, none of them a major version.`);
}

function vulnerabilities({ vulnerable }: UpdateFacts): UpdateRule {
  if (!vulnerable) return held("Its packages couldn't be checked for known vulnerabilities.");
  return vulnerable.length ? held(`It adds a known vulnerability: ${names(vulnerable)}.`) : pass("It adds no known vulnerabilities.");
}

function conflicts(f: UpdateFacts, edited: boolean): UpdateRule {
  if (f.mergeState !== "dirty") return pass("No conflicts.");
  // Dependabot redoes its own work, but not someone else's.
  return edited ? held("It has conflicts.") : refresh("It has conflicts.");
}

function checks(f: UpdateFacts, redone: boolean): UpdateRule {
  if (redone) return refresh("Its checks run again without the conflicts.");
  if (f.checks.other > 0 || f.mergeState === "unstable") return held("A check failed or is still running.");
  if (f.checks.passed === 0) return held("No checks ran on it.");
  return pass(f.checks.passed === 1 ? "Its check passed." : `All ${f.checks.passed} checks passed.`);
}

function fresh(f: UpdateFacts): UpdateRule {
  if (f.mergeState === "behind") return refresh("It's behind its base branch.");
  if (f.otherUpdateMerged) return refresh("Another update was merged after its checks ran.");
  return pass("No other update was merged since its checks ran.");
}

export function judgeUpdate(f: UpdateFacts): UpdateVerdict {
  const theirs = f.commits.filter((c) => c.author === "dependabot[bot]");
  const updates = theirs.flatMap((c) => parseUpdates(c.message));
  const edited = theirs.length < f.commits.length;
  const conflict = conflicts(f, edited);
  const rules = [origin(f), access(f), signatures(f), authors(f), size(updates), vulnerabilities(f)];
  if (f.mergeState !== "unknown") rules.push(conflict);
  rules.push(checks(f, conflict.state === "refresh"));
  if (f.mergeState === "unknown") rules.push(held("GitHub is still working out whether it can merge. Try again in a moment."));
  // Only what no rule above explains.
  else if (!["clean", "dirty", "unstable", "behind"].includes(f.mergeState))
    rules.push(held("GitHub won't merge it yet: a required review or check is missing."));
  rules.push(fresh(f));

  const stop = rules.find((r) => r.state === "held") ?? rules.find((r) => r.state === "refresh");
  return {
    state: !stop || stop.state === "pass" ? "safe" : stop.state,
    reason: stop?.text,
    rules,
    sha: f.sha,
    updates,
    passed: f.checks.passed,
    method: f.methods[0],
    edited,
    readOnly: !f.canWrite,
  };
}

/** Below 1.0 a minor version may break things too. */
export const earlyMinors = (updates: Update[]) => updates.filter((u) => u.size === "minor" && /^v?0\./.test(u.version)).map((u) => u.name);

export type PlannedStep = "merge" | "refresh";

/**
 * What one press does: at most one merge per repo. The others there passed their checks without that
 * one, so they're brought up to date and wait for a next time.
 */
export function planUpdates<T extends { repo: string; verdict: UpdateVerdict }>(picked: T[]): (T & { step: PlannedStep })[] {
  const merging = new Set<string>();
  return picked
    .filter((p) => p.verdict.state !== "held")
    .map((p) => {
      const step = p.verdict.state === "safe" && !merging.has(p.repo) ? "merge" : "refresh";
      if (step === "merge") merging.add(p.repo);
      return { ...p, step };
    });
}
