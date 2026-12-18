// The app on fictional data: the real Worker and Hub in workerd (vp dev) against a fake GitHub
// API. Shared by `pnpm screenshots` and `pnpm e2e`. Nothing here touches your GitHub account or
// .dev.vars.

import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

import { startMockGitHub } from "./mock-github.ts";

const MOCK_PORT = 4010;
export const APP = "http://127.0.0.1:5199";

async function waitForApp(timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${APP}/api/session`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`App didn't start on ${APP}`);
}

/** Starts the fake API and the app; resolves to a function that stops both. */
export async function startApp(): Promise<() => void> {
  await rm(".wrangler/screenshots", { recursive: true, force: true }); // fresh Durable Object state every run
  const mock = await startMockGitHub(MOCK_PORT);
  // 127.0.0.1, not localhost: Vite may otherwise listen on IPv6 only, which Node's fetch can't reach.
  const vite = spawn(
    "pnpm",
    ["exec", "vp", "dev", "--config", "scripts/screenshots/vite.config.ts", "--host", "127.0.0.1", "--port", "5199", "--strictPort"],
    { stdio: ["ignore", "ignore", "inherit"], detached: true },
  );
  const stop = () => {
    try {
      process.kill(-vite.pid!, "SIGTERM");
    } catch {
      // already gone
    }
    mock.close();
  };
  process.on("SIGINT", () => (stop(), process.exit(130)));
  try {
    await waitForApp();
  } catch (err) {
    stop();
    throw err;
  }
  return stop;
}
