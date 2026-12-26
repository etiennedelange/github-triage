// Run by `pnpm build`: on the Dispatch branch's Cloudflare build, puts Dispatch at the root of the preview,
// in place of the app. Everywhere else, production included, it does nothing.

import { execFileSync } from "node:child_process";
import { copyFile } from "node:fs/promises";

const BRANCH = "claude/ecstatic-ride-mom0l4";

if (process.env.WORKERS_CI_BRANCH === BRANCH) {
  execFileSync("pnpm", ["dispatch:build"], { stdio: "inherit" });
  await copyFile("dist/dispatch/index.html", "dist/client/index.html");
}
