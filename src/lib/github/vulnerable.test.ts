import { expect, it } from "vite-plus/test";

import type { GitHubAuth } from "./http";
import { lockedPackages, newlyVulnerable } from "./vulnerable";

const pnpm = (...packages: string[]) =>
  `---\nlockfileVersion: '9.0'\n\npackages:\n\n  pnpm@12.1.0:\n    resolution: {}\n\nsnapshots:\n\n  ignored@1.0.0: {}\n\n---\npackages:\n\n${packages
    .map((p) => `  ${p.startsWith("@") ? `'${p}'` : p}:\n    engines: {node: '>=20'}\n`)
    .join("\n")}\nsnapshots:\n\n  ignored@2.0.0(x@1.0.0): {}\n`;
const advisory = (id: string, name: string) => ({ ghsa_id: id, withdrawn_at: null, vulnerabilities: [{ package: { name } }] });
const PROBES = [advisory("GHSA-npm", "growl"), advisory("GHSA-actions", "tj-actions/changed-files")];
const pull = {
  repo: "me/app",
  number: 1,
  base: "b",
  mergeBase: "old",
  sha: "new",
  updates: [{ name: "actions/cache", version: "6.1.0", size: "minor" as const }],
};

/** `vulnerable`: name@version to its advisories. */
function check(over: {
  compare?: unknown;
  files?: string[];
  locks?: Record<string, string>;
  vulnerable?: Record<string, string[]>;
  malware?: string[];
  probes?: unknown[];
}) {
  const asked: string[] = [];
  const fetch: GitHubAuth["fetch"] = async (input) => {
    const url = new URL(input as string);
    if (url.pathname.includes("/dependency-graph/"))
      return over.compare ? Response.json(over.compare) : Response.json({ message: "Forbidden" }, { status: 403 });
    if (url.pathname.endsWith("/files"))
      return Response.json((over.files ?? ["package.json", "pnpm-lock.yaml"]).map((filename) => ({ filename })));
    if (url.pathname === "/advisories") {
      const affects = url.searchParams.get("affects")!.split(",");
      if (url.searchParams.get("type") === "malware")
        return Response.json(
          affects.filter((p) => over.malware?.includes(p)).map((p) => advisory("GHSA-bad", p.slice(0, p.lastIndexOf("@")))),
        );
      asked.push(...affects);
      return Response.json([
        ...(over.probes ?? PROBES),
        ...affects.flatMap((p) => (over.vulnerable?.[p] ?? []).map((id) => advisory(id, p.slice(0, p.lastIndexOf("@"))))),
      ]);
    }
    const text = over.locks?.[url.searchParams.get("ref")!];
    return text === undefined ? new Response(null, { status: 404 }) : new Response(text);
  };
  return newlyVulnerable({ token: "t", fetch }, pull).then((found) => ({ found, asked }));
}
const change = (change_type: string, name: string, ...ids: string[]) => ({
  change_type,
  name,
  vulnerabilities: ids.map((advisory_ghsa_id) => ({ advisory_ghsa_id })),
});

it("reads pnpm's and npm's lockfiles", () => {
  expect([...lockedPackages("pnpm-lock.yaml", pnpm("ws@8.23.4", "@isaacs/glob@1.1.9"))]).toEqual([
    "pnpm@12.1.0",
    "ws@8.23.4",
    "@isaacs/glob@1.1.9",
  ]);
  const packages = {
    "": { name: "app", version: "1.0.0" },
    "node_modules/@a/b": { version: "1.2.3" },
    "node_modules/x/node_modules/y": { version: "2.0.0" },
    "node_modules/alias": { name: "real", version: "3.0.0" },
    "node_modules/local": { link: true },
  };
  expect([...lockedPackages("admin/package-lock.json", JSON.stringify({ packages }))]).toEqual(["@a/b@1.2.3", "y@2.0.0", "real@3.0.0"]);
});

it("takes GitHub's comparison, less what the old version already had", async () => {
  const kept = [change("removed", "vite-plus", "GHSA-1", "GHSA-2"), change("added", "vite-plus", "GHSA-1")];
  expect((await check({ compare: kept })).found).toEqual([]);
  expect((await check({ compare: [...kept, change("added", "minimatch", "GHSA-1")] })).found).toEqual(["minimatch"]);
});

it("compares the lockfiles where GitHub won't, and asks only about what's new", async () => {
  const locks = { old: pnpm("ws@8.23.1", "glob@14.0.9"), new: pnpm("ws@8.23.4", "glob@14.0.9", "@isaacs/glob@1.1.9") };
  const { found, asked } = await check({ locks, vulnerable: { "@isaacs/glob@1.1.9": ["GHSA-3"], "glob@14.0.9": ["GHSA-4"] } });
  expect(found).toEqual(["@isaacs/glob"]);
  expect(asked).not.toContain("glob@14.0.9");
  expect((await check({ locks, vulnerable: { "ws@8.23.1": ["GHSA-5"], "ws@8.23.4": ["GHSA-5"] } })).found).toEqual([]);
  expect((await check({ locks })).found).toEqual([]);
});

it("asks for malware too, which GitHub lists apart", async () => {
  const locks = { old: pnpm("ws@8.23.1"), new: pnpm("ws@8.23.4") };
  expect((await check({ locks, malware: ["ws@8.23.4"] })).found).toEqual(["ws"]);
});

it("looks up the actions a workflow update names", async () => {
  const files = [".github/workflows/ci.yml"];
  expect(await check({ files })).toEqual({ found: [], asked: ["tj-actions/changed-files@45.0.0", "actions/cache@6.1.0"] });
  expect((await check({ files, vulnerable: { "actions/cache@6.1.0": ["GHSA-6"] } })).found).toEqual(["actions/cache"]);
});

it("goes by what each file is, not where it is", async () => {
  const lock = (version: string) => JSON.stringify({ packages: { "node_modules/ws": { version } } });
  const locks = { old: lock("8.23.1"), new: lock("8.23.4") };
  const action = [".github/actions/foo/package.json", ".github/actions/foo/package-lock.json"];
  expect((await check({ files: action, locks, vulnerable: { "ws@8.23.4": ["GHSA-7"] } })).found).toEqual(["ws"]);
  // Both kinds in one update.
  const both = [...action, ".github/workflows/ci.yml"];
  expect((await check({ files: both, locks, vulnerable: { "actions/cache@6.1.0": ["GHSA-6"] } })).found).toEqual(["actions/cache"]);
  expect((await check({ files: both, locks })).found).toEqual([]);
  for (const other of ["Cargo.lock", ".github/actions/foo/requirements.txt"])
    expect((await check({ files: [...both, other], locks })).found).toBeNull();
  expect((await check({ files: ["package.json", ".github/workflows/ci.yml"] })).found).toBeNull();
});

it("doesn't call it clean when it couldn't look", async () => {
  const locks = { old: pnpm("ws@8.23.1"), new: pnpm("ws@8.23.4") };
  // The lookup answers, but without the old package that is certainly on GitHub's list.
  expect((await check({ locks, probes: [] })).found).toBeNull();
  expect((await check({ locks: { new: locks.new } })).found).toBeNull();
  expect((await check({ locks: { ...locks, new: "something else" } })).found).toBeNull();
  // Older pnpm wrote its names another way.
  for (const old of ["/lodash@4.17.20", "/@babel/core@7.0.0", "/lodash/4.17.20"])
    expect((await check({ locks: { ...locks, new: pnpm("ws@8.23.4", old) } })).found).toBeNull();
  // Not from the registry, so there's nothing to look up.
  expect((await check({ locks: { ...locks, new: pnpm("ws@8.23.4", "mine@file:packages/mine") } })).found).toEqual([]);
  expect((await check({ files: ["Cargo.lock"] })).found).toBeNull();
  expect((await check({ compare: [], files: [".devcontainer/devcontainer-lock.json"] })).found).toBeNull();
});
