import { describe, expect, it } from "vite-plus/test";

import {
  baseOf,
  briefFor,
  changesFrom,
  ciFailures,
  flagsIn,
  flagsOfCommits,
  flagsOfReview,
  submittedReview,
  withoutLines,
  type Commit,
  type DiffFile,
  type RecapRun,
  type RepoRecap,
} from "./recap";

const file = (filename: string, patch: string, status = "modified"): DiffFile => ({ filename, status, additions: 1, deletions: 0, patch });
const titles = (...files: DiffFile[]) => flagsIn(files, (p) => `/${p}`).map((f) => f.title);
// Put together here, so this file holds nothing that looks like a real key.
const KEY = `AKIA${"ABCDEFGH12345678"}`;

describe("flagsIn", () => {
  it.each([
    ["src/a.ts", `+const k = "${KEY}"`, "Looks like a secret"],
    ["README.md", `+${KEY}`, "Looks like a secret"],
    [".github/workflows/a.yml", "+on: pull_request_target", "Workflow runs with secrets for outside pull requests"],
    [".github/workflows/a.yml", "+  run: echo ${{ github.event.issue.title }}", "Workflow puts outside text into a script"],
    [".github/workflows/a.yml", "+  - uses: someone/thing@v1", "Action not pinned to a commit"],
    ["src/a.ts", "+  rejectUnauthorized: false", "Certificate checks switched off"],
    ["src/a.ts", "+const a = 1; // \u202E", "Invisible direction-changing characters"],
    ["package.json", '+    "postinstall": "node x.js",', "Script that runs on install"],
    ["package.json", '+    "thing": "github:someone/thing",', "Package from outside the registry"],
    ["package.json", '+    "left-pad": "^1.0.0",', "New package: left-pad"],
    ["pnpm-workspace.yaml", "-minimumReleaseAge: 1440", "Install protection changed"],
    ["src/a.test.ts", "+  it.skip('x', () => {})", "Test switched off"],
  ])("flags %s: %s", (path, patch, title) => expect(titles(file(path, patch))).toEqual([title]));

  it.each([
    ["a removed line", "src/a.ts", "-eval(x)"],
    ["a version bump", "package.json", '-    "hono": "4.1.0",\n+    "hono": "4.2.0",'],
    ["the package's own version and links", "package.json", '+  "version": "1.2.0",\n+    "url": "https://github.com/a/b"'],
    ["a pinned action", ".github/workflows/a.yml", `+  - uses: a/b@${"0123456789".repeat(4)}`],
    ["GitHub's own action", ".github/workflows/a.yml", "+  - uses: actions/checkout@v5"],
    ["docs about eval", "docs/a.md", "+Never use eval(x)"],
  ])("leaves %s alone", (_, path, patch) => expect(titles(file(path, patch))).toEqual([]));

  it("flags deleted tests and added environment files, but not an example", () => {
    expect(
      titles(file("src/a.test.ts", "-x", "removed"), file(".env.production", "+A=1", "added"), file(".env.example", "+A=", "added")),
    ).toEqual(["Test deleted", "Environment file added"]);
  });

  it("never repeats the secret it found", () => {
    expect(JSON.stringify(flagsIn([file("a.ts", `+${KEY}`)], (p) => p))).not.toContain(KEY);
  });
});

const commit = (over: Partial<Commit>): Commit => ({
  oid: "a",
  title: "Change",
  url: "/a",
  at: "2026-01-02T00:00:00Z",
  author: "me",
  signed: true,
  checks: "passing",
  ...over,
});
const pr = (number: number, title = "A PR", labels: string[] = []) => ({ number, title, url: `/${number}`, labels });

describe("baseOf", () => {
  it("follows the default branch past a merged branch, however new its commits are", () => {
    // merge → main1 (old), with the branch's commit second: it is never followed.
    const parents = new Map([
      ["merge2", "merge1"],
      ["merge1", "main1"],
      ["side", "main0"],
    ]);
    expect(baseOf("merge2", parents)).toBe("main1");
  });
  it("has none when the period goes back to the first commit", () => {
    expect(
      baseOf(
        "b",
        new Map([
          ["b", "a"],
          ["a", undefined],
        ]),
      ),
    ).toBeUndefined();
  });
});

describe("withoutLines", () => {
  it("lists what no rule could read, but not lockfiles, deletions or files that only moved", () => {
    const bare = (filename: string, status = "modified", additions = 1) => ({ filename, status, additions, deletions: 0 });
    const files = [bare("big.ts"), bare("logo.png", "added", 0), bare("dist/app.js"), bare("pnpm-lock.yaml"), bare("gone.ts", "removed")];
    expect(withoutLines([...files, bare("moved.ts", "renamed", 0), file("read.ts", "+a")])).toEqual(["big.ts", "logo.png", "dist/app.js"]);
  });
});

describe("commits", () => {
  it("lists a pull request once, and knows a security fix by title or label", () => {
    const changes = changesFrom([
      commit({ pr: pr(1) }),
      commit({ pr: pr(1) }),
      commit({ pr: pr(2, "Bump x", ["Security"]) }),
      commit({ title: "Fix CVE-2026-1" }),
    ]);
    expect(changes.map((c) => [c.number, c.security])).toEqual([
      [1, false],
      [2, true],
      [undefined, true],
    ]);
  });

  it("flags what went in unreviewed, unsigned or failing", () => {
    expect(
      flagsOfCommits([commit({}), commit({ pr: pr(1), signed: false }), commit({ pr: pr(2), checks: "failing" })], "/diff").map(
        (f) => f.title,
      ),
    ).toEqual([
      "1 commit pushed without a pull request",
      "1 commit without a valid signature",
      "1 commit on the default branch with failing checks",
    ]);
  });
});

let id = 0;
const run = (state: RecapRun["state"], hour: number, sha: string, over: Partial<RecapRun> = {}): RecapRun => ({
  id: ++id,
  attempt: 1,
  repo: "a/b",
  name: "CI",
  subject: "main",
  branch: "main",
  url: `/${sha}`,
  state,
  startedAt: `2026-01-01T${String(hour).padStart(2, "0")}:00:00Z`,
  updatedAt: `2026-01-01T${String(hour).padStart(2, "0")}:05:00Z`,
  group: "1",
  sha,
  commit: `commit ${sha}`,
  ...over,
});
const story = (...runs: RecapRun[]) => ciFailures(runs).map((f) => [f.times, f.fix?.how, f.fix?.title]);

describe("ciFailures", () => {
  it("pairs a stretch of failures with the next run that passed, in any order", () => {
    expect(story(run("passed", 3, "c"), run("failed", 1, "a"), run("failed", 2, "b"), run("passed", 0, "z"))).toEqual([
      [2, "commit", "commit c"],
    ]);
  });
  it("tells a rerun from a fix", () => {
    expect(story(run("failed", 1, "a"), run("passed", 2, "a"))[0][1]).toBe("rerun");
    expect(story(run("passed", 1, "a", { attempt: 2, failedBefore: true }))).toEqual([[1, "rerun", "Run again, same commit"]]);
  });
  it("doesn't call a passed run that was run again a failure", () => {
    expect(story(run("passed", 1, "a", { attempt: 2, failedBefore: false }))).toEqual([]);
  });
  it("doesn't take another branch or workflow passing for a fix", () => {
    expect(story(run("failed", 1, "a"), run("passed", 2, "b", { branch: "other" }), run("passed", 3, "c", { group: "2" }))).toEqual([
      [1, undefined, undefined],
    ]);
  });
});

const recap: RepoRecap = {
  repo: "a/b",
  commits: 1,
  additions: 1,
  deletions: 0,
  changes: [],
  changesInAll: 0,
  flags: [],
  failures: [],
  alerts: [],
  unread: [],
};

describe("briefFor", () => {
  it("masks secrets, all of a private key, and never shows environment files", () => {
    const pem = `+-----BEGIN RSA ${"PRIVATE"} KEY-----\n+keybody\n+-----END RSA ${"PRIVATE"} KEY-----\n+after`;
    const { text, left } = briefFor(recap, [file("a.ts", `+${KEY}`), file("b.pem", pem), file(".env", "+PASSWORD=hunter2", "added")]);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain("keybody");
    expect(text).toContain("+after");
    expect(text).not.toContain("hunter2");
    expect(left).toEqual([".env"]);
  });

  it("puts workflows first and says what didn't fit", () => {
    const { text, left } = briefFor(recap, [file("docs/a.md", "+".repeat(900)), file(".github/workflows/a.yml", "+on: push")], 600);
    expect(text).toContain("+on: push");
    expect(left).toEqual(["docs/a.md"]);
    expect(text).toContain("not shown to you:\ndocs/a.md");
  });
});

describe("Claude's review", () => {
  it("links only to files that changed", () => {
    const review = submittedReview.parse({
      summary: "x",
      concerns: [
        { level: "danger", title: "Real", why: "", path: "src/a.ts" },
        { level: "check", title: "Made up", why: "", path: "https://evil.example" },
      ],
    });
    expect(flagsOfReview(review, new Set(["src/a.ts"]), (p) => `/${p}`).map((f) => f.url)).toEqual(["/src/a.ts", undefined]);
  });
});
