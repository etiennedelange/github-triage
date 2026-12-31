// Which packages an update brings in with a known vulnerability the old versions didn't have.
// GitHub compares public repositories itself. It refuses private ones without a paid plan, so there the
// lockfiles are compared here and GitHub's public advisories are asked about what's new.

import { z } from "zod";

import type { Update } from "@/lib/updates";

import { raw, rest, type GitHubAuth } from "./http";

const compared = z.array(
  z.object({
    change_type: z.string(),
    name: z.string(),
    vulnerabilities: z.array(z.object({ advisory_ghsa_id: z.string() })),
  }),
);
const files = z.array(z.object({ filename: z.string() }));
const advisories = z.array(
  z.object({
    ghsa_id: z.string(),
    withdrawn_at: z.string().nullish(),
    vulnerabilities: z.array(z.object({ package: z.object({ name: z.string().nullable() }).nullable() })).nullable(),
  }),
);
const npmLock = z.object({
  packages: z.record(z.string(), z.object({ name: z.string().optional(), version: z.string().optional(), link: z.boolean().optional() })),
});

type Found = { name: string; id: string };
type Ecosystem = "npm" | "actions";

/** An update that swaps one version for another with the same problem doesn't make anything worse. */
function newOnes(added: Found[], removed: Found[]): string[] {
  const had = new Set(removed.map((f) => `${f.name} ${f.id}`));
  return [...new Set(added.filter((f) => !had.has(`${f.name} ${f.id}`)).map((f) => f.name))].toSorted();
}

/** Every `name@version` in a pnpm or npm lockfile. pnpm may keep two documents in one file. */
export function lockedPackages(path: string, text: string): Set<string> {
  const found = new Set<string>();
  if (path.endsWith("package-lock.json")) {
    for (const [at, { name, version, link }] of Object.entries(npmLock.parse(JSON.parse(text)).packages))
      if (at.includes("node_modules/") && version && !link) found.add(`${name ?? at.split("node_modules/").at(-1)}@${version}`);
    return found;
  }
  let inside = false;
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) inside = line.startsWith("packages:");
    const key = inside && line.match(/^ {2}(['"]?)(\S.*)\1:/)?.[2];
    if (!key) continue;
    const registry = key.match(/^((?:@[^@/\s]+\/)?[^@/\s]+@\d[^\s:(]*)/)?.[1];
    if (registry) found.add(registry);
    // A folder, link or repository isn't in the advisories. Any other form would be missed without a word.
    else if (!/^(@[^@/\s]+\/)?[^@/\s]+@[a-z+]+:/.test(key)) throw new Error("The lockfile has a form this doesn't know.");
  }
  return found;
}

/** Old versions GitHub has long listed. A lookup that doesn't return its own can't be trusted to have worked. */
const PROBE: Record<Ecosystem, string> = { npm: "growl@1.9.2", actions: "tj-actions/changed-files@45.0.0" };
const nameOf = (pkg: string) => pkg.slice(0, pkg.lastIndexOf("@"));
/** Keeps the address well within what GitHub accepts. */
const PER_LOOKUP = 80;
const PAGE = 100;

async function known(auth: GitHubAuth, ecosystem: Ecosystem, packages: string[]): Promise<Found[]> {
  const probe = PROBE[ecosystem];
  const chunks = Array.from({ length: Math.ceil(packages.length / PER_LOOKUP) }, (_, i) =>
    packages.slice(i * PER_LOOKUP, (i + 1) * PER_LOOKUP),
  );
  const answers = await Promise.all(
    chunks.map(async (chunk) => {
      const names = new Set(chunk.map(nameOf));
      if (names.has(nameOf(probe))) throw new Error("It contains the package that tests the lookup.");
      const affects = [probe, ...chunk].map(encodeURIComponent).join(",");
      const ask = async (type: "reviewed" | "malware") => {
        const path = `/advisories?type=${type}&ecosystem=${ecosystem}&per_page=${PAGE}&affects=${affects}`;
        const list = advisories.parse(await rest(auth, path));
        if (list.length === PAGE) throw new Error("There are more advisories than were read.");
        return list.flatMap((a) =>
          (a.vulnerabilities ?? []).map((v) => ({ name: v.package?.name ?? "", id: a.ghsa_id, gone: a.withdrawn_at })),
        );
      };
      // GitHub leaves malware out unless it's asked for. The probe isn't malware, so only the first answer has it.
      const [reviewed, malware] = await Promise.all([ask("reviewed"), ask("malware")]);
      if (!reviewed.some((h) => h.name === nameOf(probe))) throw new Error("The advisories didn't include the one that's always there.");
      return [...reviewed, ...malware].filter((h) => names.has(h.name) && !h.gone);
    }),
  );
  return answers.flat();
}

type Pull = { repo: string; number: number; base: string; mergeBase: string; sha: string; updates: Update[] };

async function fromComparison(auth: GitHubAuth, { repo, base, sha }: Pull): Promise<string[] | null> {
  const list = await rest(auth, `/repos/${repo}/dependency-graph/compare/${base}...${sha}`).then(
    (r) => compared.parse(r),
    () => [],
  );
  // Nothing at all isn't an answer: an update changes something.
  if (!list.length) return null;
  const of = (type: string) =>
    list.filter((d) => d.change_type === type).flatMap((d) => d.vulnerabilities.map((v) => ({ name: d.name, id: v.advisory_ghsa_id })));
  return newOnes(of("added"), of("removed"));
}

const LOCK = /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$/;
const MANIFEST = /(^|\/)(package\.json|pnpm-workspace\.yaml)$/;
const ACTION = /^\.github\/workflows\/[^/]+\.ya?ml$|(^|\/)action\.ya?ml$/;

async function fromFiles(auth: GitHubAuth, { repo, number, mergeBase, sha, updates }: Pull): Promise<string[] | null> {
  const changed = files.parse(await rest(auth, `/repos/${repo}/pulls/${number}/files?per_page=${PAGE}`)).map((f) => f.filename);
  if (changed.length === PAGE) return null;
  const locks = changed.filter((f) => LOCK.test(f));
  const actions = changed.some((f) => ACTION.test(f));
  // Any other file may hold packages this can't read, and a manifest says nothing without its lockfile.
  if (!changed.every((f) => LOCK.test(f) || ACTION.test(f) || MANIFEST.test(f))) return null;
  if (!locks.length && (!actions || changed.some((f) => MANIFEST.test(f)))) return null;
  const named = updates.map((u) => `${u.name}@${u.version}`);
  // Only the new versions: one the old version shares is held as well, which is rare and errs on the safe side.
  const found = actions ? await known(auth, "actions", named) : [];
  if (!locks.length) return newOnes(found, []);
  const read = async (ref: string) => {
    const each = await Promise.all(
      locks.map(async (f) =>
        lockedPackages(f, await raw(auth, `/repos/${repo}/contents/${f.split("/").map(encodeURIComponent).join("/")}?ref=${ref}`)),
      ),
    );
    if (each.some((packages) => !packages.size)) throw new Error("A lockfile couldn't be read.");
    return new Set(each.flatMap((packages) => [...packages]));
  };
  const [before, after] = await Promise.all([read(mergeBase), read(sha)]);
  const added = await known(auth, "npm", [...after.difference(before)]);
  const removed = added.length ? await known(auth, "npm", [...before.difference(after)]) : [];
  return newOnes([...found, ...added], removed);
}

/** Their names, or null when it couldn't be checked. */
export async function newlyVulnerable(auth: GitHubAuth, pull: Pull): Promise<string[] | null> {
  try {
    return (await fromComparison(auth, pull)) ?? (await fromFiles(auth, pull));
  } catch (e) {
    console.error(
      `github: couldn't check ${pull.repo}#${pull.number} for vulnerabilities: ${e instanceof Error ? e.message.slice(0, 200) : "unknown"}`,
    );
    return null;
  }
}
