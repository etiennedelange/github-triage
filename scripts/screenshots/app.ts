// Starts the real app on the fake GitHub API: for `pnpm demo` and `pnpm screenshots`.
// It uses its own Worker config and throwaway state, so it never reads your .dev.vars.

import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";

import { startMockGitHub } from "./mock-github.ts";

const MOCK_PORT = 4010;

/** Resolves once the app answers. */
export async function startApp(port: number): Promise<{ url: string; stop: () => void }> {
  await rm(".wrangler/screenshots", { recursive: true, force: true }); // fresh Durable Object state every run
  const mock = await startMockGitHub(MOCK_PORT);
  // 127.0.0.1, not localhost: Vite may otherwise listen on IPv6 only, which Node's fetch can't reach.
  const vite = spawn(
    "pnpm",
    ["exec", "vp", "dev", "--config", "scripts/screenshots/vite.config.ts", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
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
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stop(), process.exit(130)));

  const url = `http://127.0.0.1:${port}`;
  const until = Date.now() + 90_000;
  while (Date.now() < until) {
    try {
      if ((await fetch(`${url}/api/session`)).ok) return { url, stop };
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error(`The app didn't start on ${url}`);
}
