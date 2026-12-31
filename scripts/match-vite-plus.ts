// Sets the catalog's `vite` (and `vitest`, if it's there) to the versions its `vite-plus` was built
// with. Vite+ refuses to run when they differ, and Dependabot only updates `vite-plus`.
// match-vite-plus.yml runs it on Dependabot's pull requests. It only reads from the npm registry.
import { readFile, writeFile } from "node:fs/promises";

const FILE = "pnpm-workspace.yaml";
const EXACT = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;
const before = await readFile(FILE, "utf8");

const version = before.match(new RegExp(`^  vite-plus: (${EXACT})$`, "m"))?.[1];
if (!version) throw new Error(`${FILE} has no exact vite-plus version in its catalog`);

const res = await fetch(`https://registry.npmjs.org/vite-plus/${version}`);
if (!res.ok) throw new Error(`npm answered ${res.status} for vite-plus ${version}`);
const { dependencies } = (await res.json()) as { dependencies?: Record<string, string> };

// Only these two packages, only at an exact version: anything else stops here.
const wanted = {
  vite: new RegExp(`^npm:@voidzero-dev/vite-plus-core@${EXACT}$`),
  vitest: new RegExp(`^${EXACT}$`),
};
let after = before;
for (const [name, allowed] of Object.entries(wanted)) {
  const line = new RegExp(`^  ${name}: (?!")\\S+$`, "m");
  if (!line.test(after)) {
    if (name === "vite") throw new Error(`${FILE} has no vite in its catalog`);
    continue;
  }
  const value = dependencies?.[name];
  if (!allowed.test(value ?? "")) throw new Error(`vite-plus ${version} asks for an unexpected ${name}: ${value}`);
  after = after.replace(line, `  ${name}: ${value}`);
}

if (after === before) console.log(`Already matches vite-plus ${version}`);
else {
  await writeFile(FILE, after);
  console.log(`Matched to vite-plus ${version}`);
}
