import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { graphql, RateLimitError } from "./http";
import { toFailure } from "./result";

const limited = (headers: Record<string, string>) => async () =>
  Response.json({ errors: [{ message: "API rate limit already exceeded for user ID 1." }] }, { headers });

describe("graphql, once the quota is spent", () => {
  afterEach(() => void vi.restoreAllMocks());

  it("says when to ask again: GitHub's reset time, its retry-after, or a minute", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const reset = Math.floor(Date.now() / 1000) + 1800;
    const resetAt = async (headers: Record<string, string>) => {
      const err: unknown = await graphql({ token: "t", fetch: limited(headers) }, "query Q { a }", {}).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(RateLimitError);
      return (err as RateLimitError).resetAt;
    };
    expect(await resetAt({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": `${reset}` })).toBe(reset * 1000);
    expect((await resetAt({ "retry-after": "30" })) - Date.now()).toBeCloseTo(30_000, -3);
    expect((await resetAt({})) - Date.now()).toBeCloseTo(60_000, -3);
  });

  it("doesn't ask GitHub before that, and passes the time on to the page", async () => {
    const send = vi.fn<typeof fetch>();
    const until = Date.now() + 60_000;
    const err: unknown = await graphql({ token: "t", fetch: send, graphqlPausedUntil: until }, "query Q { a }", {}).catch(
      (e: unknown) => e,
    );
    expect(send).not.toHaveBeenCalled();
    expect(toFailure(err)).toMatchObject({ kind: "github", resetAt: new Date(until).toISOString() });
  });
});
