import { describe, expect, it } from "vite-plus/test";

import { earlyMinors, judgeUpdate, parseUpdates, planUpdates, type UpdateFacts, type UpdateVerdict } from "./updates";

const message = (...updates: [name: string, version: string, size?: string][]) =>
  `Bump the npm group\n\nUpdates \`fast-uri\` from 3.0.1 to 3.1.2\nUpdates \`left-pad\` from 1.9.0 to 2.0.0\n\n---\nupdated-dependencies:\n${updates
    .map(
      ([name, version, size]) =>
        `- dependency-name: ${name}\n  dependency-version: ${version}\n  dependency-type: direct:production${size ? `\n  update-type: version-update:semver-${size}` : ""}\n  dependency-group: npm\n`,
    )
    .join("")}...\n\nSigned-off-by: dependabot[bot] <support@github.com>`;

const commit = (text = message(["hono", "4.13.3", "patch"])) => ({ author: "dependabot[bot]", verified: true, parents: 1, message: text });
const facts = (over: Partial<UpdateFacts> = {}): UpdateFacts => ({
  viewer: "me",
  author: "dependabot[bot]",
  open: true,
  draft: false,
  sha: "a".repeat(40),
  mergeState: "clean",
  commits: [commit()],
  moreCommits: false,
  checks: { passed: 4, other: 0 },
  vulnerable: [],
  otherUpdateMerged: false,
  canPush: true,
  canWrite: true,
  methods: ["squash"],
  ...over,
});
const judge = (over?: Partial<UpdateFacts>) => {
  const { state, reason } = judgeUpdate(facts(over));
  return [state, reason];
};

describe("parseUpdates", () => {
  it("reads every update, quoted names too", () => {
    expect(parseUpdates(message(['"@types/react"', "19.3.4", "patch"], ["hono", "5.0.3", "major"]))).toEqual([
      { name: "@types/react", version: "19.3.4", size: "patch" },
      { name: "hono", version: "5.0.3", size: "major" },
    ]);
  });

  it("falls back to the versions in the text when no type is given", () => {
    const sizes = parseUpdates(message(["fast-uri", "3.1.2"], ["left-pad", "2.0.0"], ["unheard-of", "1.0.0"])).map((u) => u.size);
    expect(sizes).toEqual(["minor", "major", null]);
  });

  it("finds nothing in other messages", () => expect(parseUpdates("Merge branch 'main'")).toEqual([]));
});

describe("judgeUpdate", () => {
  it("lists every rule, and takes its verdict from them", () => {
    expect(judgeUpdate(facts()).rules.map((r) => r.state)).toEqual(Array(9).fill("pass"));
    const major = judgeUpdate(facts({ commits: [commit(message(["hono", "5.0.3", "major"]))], otherUpdateMerged: true }));
    expect(major.rules.filter((r) => r.state !== "pass")).toEqual([
      { state: "held", text: "Major version: hono." },
      { state: "refresh", text: "Another update was merged after its checks ran." },
    ]);
    expect(major).toMatchObject({ state: "held", reason: "Major version: hono." });
    // Dependabot redoes these, so old results don't count against it.
    expect(judgeUpdate(facts({ mergeState: "dirty", checks: { passed: 0, other: 2 } })).state).toBe("refresh");
  });

  it("says when the app itself can only look", () => {
    expect(judgeUpdate(facts({ canWrite: false }))).toMatchObject({ state: "safe", readOnly: true });
    expect(judgeUpdate(facts())).toMatchObject({ readOnly: false });
  });

  it("passes a minor or patch update whose checks passed", () => {
    expect(judgeUpdate(facts())).toMatchObject({ state: "safe", method: "squash", passed: 4, edited: false });
  });

  it("leaves a group with one major version for you", () => {
    expect(judge({ commits: [commit(message(["a", "1.1.0", "minor"], ["hono", "5.0.3", "major"]))] })).toEqual([
      "held",
      "Major version: hono.",
    ]);
  });

  it("leaves what it can't size for you", () => {
    expect(judge({ commits: [commit(message(["unheard-of", "1.0.0"]))] })[1]).toContain("unheard-of");
    expect(judge({ commits: [commit("Bump things")] })[0]).toBe("held");
  });

  it("holds one that adds a known vulnerability, or that couldn't be checked for them", () => {
    expect(judge({ vulnerable: ["minimatch"] })).toEqual(["held", "It adds a known vulnerability: minimatch."]);
    expect(judge({ vulnerable: null })).toEqual(["held", "Its packages couldn't be checked for known vulnerabilities."]);
  });

  it("needs checks, all of them passed", () => {
    expect(judge({ checks: { passed: 0, other: 0 } })).toEqual(["held", "No checks ran on it."]);
    expect(judge({ checks: { passed: 3, other: 1 } })[0]).toBe("held");
    for (const mergeState of ["blocked", "unstable", "unknown", "draft", "something-new"]) expect(judge({ mergeState })[0]).toBe("held");
  });

  it("holds anything that isn't purely Dependabot's", () => {
    expect(judge({ author: "dependabot-fan" })[0]).toBe("held");
    expect(judge({ commits: [{ ...commit(), verified: false }] })[0]).toBe("held");
    expect(judge({ moreCommits: true })[0]).toBe("held");
    const extra = { author: "me", verified: true, parents: 1, message: "Fix types" };
    expect(judge({ commits: [commit(), extra] })).toEqual(["held", "me added a commit to it."]);
    expect(judge({ commits: [commit(), { ...extra, author: "sam", parents: 2 }] })[0]).toBe("held");
  });

  it("allows a workflow's repair and bringing it up to date yourself", () => {
    const repair = { author: "github-actions[bot]", verified: true, parents: 1, message: "Match" };
    const update = { author: "Me", verified: true, parents: 2, message: "Merge branch 'main'" };
    expect(judgeUpdate(facts({ commits: [commit(), repair, update] }))).toMatchObject({ state: "safe", edited: true });
  });

  it("runs the checks again after another update was merged", () => {
    expect(judge({ otherUpdateMerged: true })[0]).toBe("refresh");
    expect(judge({ mergeState: "behind" })[0]).toBe("refresh");
    expect(judge({ mergeState: "dirty" })[0]).toBe("refresh");
    // Still held first by what a rerun can't fix.
    expect(judge({ otherUpdateMerged: true, commits: [commit(message(["hono", "5.0.3", "major"]))] })[0]).toBe("held");
  });

  it("holds conflicts Dependabot won't redo, and repos you can't merge in", () => {
    const repair = { author: "github-actions[bot]", verified: true, parents: 1, message: "Match" };
    expect(judge({ mergeState: "dirty", commits: [commit(), repair] })).toEqual(["held", "It has conflicts."]);
    expect(judge({ canPush: false })[0]).toBe("held");
  });
});

it("merges one update per repo and refreshes the rest", () => {
  const of = (repo: string, state: UpdateVerdict["state"]) => ({ repo, verdict: { ...judgeUpdate(facts()), state } });
  const plan = planUpdates([of("a", "refresh"), of("a", "safe"), of("a", "safe"), of("b", "safe"), of("b", "held")]);
  expect(plan.map((p) => `${p.repo} ${p.step}`)).toEqual(["a refresh", "a merge", "a refresh", "b merge"]);
});

it("points out minor versions below 1.0", () => {
  expect(earlyMinors(parseUpdates(message(["cn", "0.5.2", "minor"], ["x", "0.5.3", "patch"], ["y", "1.2.0", "minor"])))).toEqual(["cn"]);
});
