// Makes the package people run with `npx`: the built app, its launcher and one dependency (the runtime).
// It lists what goes in, so nothing else can: `dist/` may hold your own `.dev.vars`.
//
//   pnpm pack:local     writes dist/npm, and a .tgz of it to try out

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = "dist/npm";
const root = JSON.parse(readFileSync("package.json", "utf8"));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "dist/github_triage"), { recursive: true });

for (const file of ["cli.mjs", "token.mjs"]) cpSync(join("local", file), join(OUT, "local", file));
cpSync("LICENSE.md", join(OUT, "LICENSE.md"));
cpSync("local/README.md", join(OUT, "README.md"));
cpSync("dist/client", join(OUT, "dist/client"), { recursive: true });
cpSync("dist/github_triage/index.js", join(OUT, "dist/github_triage/index.js"));
// The built config also names paths on this machine, the live address and who may sign in there.
const { name, compatibility_date, compatibility_flags, assets } = JSON.parse(readFileSync("dist/github_triage/wrangler.json", "utf8"));
writeFileSync(join(OUT, "dist/github_triage/wrangler.json"), JSON.stringify({ name, compatibility_date, compatibility_flags, assets }));
cpSync("dist/github_triage/assets", join(OUT, "dist/github_triage/assets"), {
  recursive: true,
  filter: (path) => !path.endsWith(".map"),
});

writeFileSync(
  join(OUT, "package.json"),
  JSON.stringify(
    {
      name: root.name,
      version: root.version,
      description: "Your GitHub, most urgent first. Runs on your own computer.",
      license: root.license,
      funding: "https://github.com/sponsors/etiennedelange",
      repository: "github:etiennedelange/github-triage",
      type: "module",
      bin: { [root.name]: "local/cli.mjs" },
      files: ["local", "dist"],
      engines: { node: ">=22.19.0" },
      dependencies: { miniflare: root.devDependencies.miniflare, undici: root.devDependencies.undici },
    },
    null,
    2,
  ),
);

execFileSync("npm", ["pack", "--pack-destination", ".."], { cwd: OUT, stdio: "inherit" });
