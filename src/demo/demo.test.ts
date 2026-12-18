import { afterAll, describe, expect, it } from "vite-plus/test";

import type { EdgeEnv } from "@/edge/env";

import { DEMO_API, demoApi, demoEnv } from "./github.ts";

const realFetch = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});

describe("the demo", () => {
  it("is off unless DEMO is 1", () => {
    const env = { GITHUB_CLIENT_ID: "real" } as EdgeEnv;
    expect(demoEnv(env)).toBe(env);
  });

  it("drops real secrets, points both APIs at the fake, and lets nothing else out", async () => {
    const env = demoEnv({ DEMO: "1", GITHUB_CLIENT_ID: "real", SESSION_SECRET: "real", ANTHROPIC_API_KEY: "sk-real" } as EdgeEnv);
    expect(env.GITHUB_CLIENT_ID).toBe("");
    expect(env.SESSION_SECRET).toBe("");
    expect(env.ANTHROPIC_API_KEY).toBe("demo-key");
    expect(env.GITHUB_API_URL).toBe(DEMO_API);
    expect(env.ANTHROPIC_API_URL).toBe(DEMO_API);
    await expect(fetch("https://api.github.com/user")).rejects.toThrow(/no requests leave the demo/);
    const labels = await fetch(`${DEMO_API}/repos/acme/api/labels`);
    expect(await labels.json()).toContainEqual({ name: "bug" });
  });

  it("answers the inbox query from the fixtures", async () => {
    const res = await demoApi(new Request(`${DEMO_API}/graphql`, { method: "POST", body: JSON.stringify({ query: "query Inbox { x }" }) }));
    const body = (await res.json()) as { data: { viewer: { login: string } } };
    expect(body.data.viewer.login).toBe("demo");
  });
});
