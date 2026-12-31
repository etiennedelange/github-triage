import { describe, expect, it } from "vite-plus/test";

import { GitHubError } from "./github/http";
import { MissingTokenError } from "./github/result";
import { isFresh, lastGood, newest, type Snapshot } from "./snapshot";

describe("stored snapshot", () => {
  const stored: Snapshot = { fetchedAt: "2026-01-01T00:00:00Z" };
  const at = Date.parse(stored.fetchedAt);

  it("is current for its time, or until GitHub reports a change", () => {
    expect(isFresh(stored, 60_000, 0, at + 59_000)).toBe(true);
    expect(isFresh(stored, 60_000, 0, at + 60_000)).toBe(false);
    expect(isFresh(stored, 60_000, at + 1, at + 2)).toBe(false);
  });

  it("never gives way to an older one", () => {
    const old = { ok: true as const, data: stored };
    const fresh = { ok: true as const, data: { ...stored, fetchedAt: "2026-01-01T00:05:00Z" } };
    expect(newest(fresh, old)).toBe(fresh);
    expect(newest(old, fresh)).toBe(fresh);
    expect(newest(undefined, old)).toBe(old);
  });

  it("stands in when GitHub fails, but not when you need to sign in", () => {
    expect(lastGood(stored, new GitHubError("Bad gateway", 502))).toMatchObject({ fetchedAt: stored.fetchedAt, stale: { status: 502 } });
    expect(() => lastGood(undefined, new GitHubError("Bad gateway", 502))).toThrow("Bad gateway");
    expect(() => lastGood(stored, new GitHubError("Bad credentials", 401))).toThrow("Bad credentials");
    expect(() => lastGood(stored, new MissingTokenError())).toThrow();
  });
});
