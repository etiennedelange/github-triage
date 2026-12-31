import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vite-plus/test";

import { claudeReviewer, claudeSetup, reviewerWith, whyNotStarted } from "./reviewer";

const REVIEW = { summary: "Fine.", concerns: [] };
const call = (id: string, input: unknown) => ({ type: "agent.custom_tool_use", id, name: "submit_review", input });
const answered = (id: string) => ({ type: "user.custom_tool_result", custom_tool_use_id: id });
const idle = (type: string) => ({ type: "session.status_idle", stop_reason: { type } });

/** `events`: newest first, as asked for. */
function reviewer(...events: unknown[]) {
  const send = vi.fn(async (_id: string, _body: { events: { is_error?: boolean }[] }) => undefined);
  const create = vi.fn(async (_body: Record<string, unknown>) => ({ id: "sesn_1" }));
  const list = async function* () {
    yield* events;
  };
  const sessions = { create, events: { send, list } } as unknown as Anthropic["beta"]["sessions"];
  return { send, create, ...reviewerWith(sessions, "agent_1", "env_1") };
}

describe("claudeReviewer", () => {
  it("is off until the agent, its environment and a way to sign in are all set", () => {
    const ids = { CLAUDE_AGENT_ID: "agent_1", CLAUDE_ENVIRONMENT_ID: "env_1" };
    expect(claudeReviewer({})).toBeUndefined();
    expect(claudeReviewer(ids)).toBeUndefined();
    expect(claudeReviewer({ ANTHROPIC_API_KEY: "x" })).toBeUndefined();
    expect(claudeReviewer({ ...ids, ANTHROPIC_API_KEY: "x" })).toBeDefined();
    expect(claudeReviewer({ ...ids, CLAUDE: { fetch } })).toBeDefined();
  });

  it("knows which steps of the set-up are left", () => {
    expect(claudeSetup({})).toEqual({ agent: false, environment: false, signIn: false });
    expect(claudeSetup({ CLAUDE_AGENT_ID: "agent_1", ANTHROPIC_API_KEY: "x" })).toEqual({ agent: true, environment: false, signIn: true });
  });

  it("points at the set-up when that is what's wrong", () => {
    const failed = (status: number) => whyNotStarted(Anthropic.APIError.generate(status, undefined, "no", new Headers()));
    expect(failed(401)).toMatch(/sign-in/);
    expect(failed(404)).toMatch(/IDs/);
    expect(failed(500)).toMatch(/Try again/);
  });

  it("starts a session with a spending limit", async () => {
    const r = reviewer();
    expect(await r.start("a/b", "brief")).toBe("sesn_1");
    expect(r.create.mock.calls[0][0].budget).toEqual({ type: "limit", max_list_cost: { amount: "50", currency: "USD" } });
  });

  it("takes the review and answers the call", async () => {
    const r = reviewer(idle("requires_action"), call("1", REVIEW));
    expect(await r.check("s")).toEqual({ state: "done", review: REVIEW });
    expect(r.send.mock.calls[0][1].events[0].is_error).toBe(false);
  });

  it("sends a malformed review back once, then waits", async () => {
    const first = reviewer(call("1", { summary: "" }));
    expect(await first.check("s")).toEqual({ state: "running" });
    expect(first.send.mock.calls[0][1].events[0].is_error).toBe(true);
    const later = reviewer(answered("1"), call("1", { summary: "" }));
    expect(await later.check("s")).toEqual({ state: "running" });
    expect(later.send).not.toHaveBeenCalled();
  });

  it("says why there is no review", async () => {
    expect(await reviewer().check("s")).toEqual({ state: "running" });
    expect(await reviewer(idle("end_turn")).check("s")).toMatchObject({ state: "failed", reason: expect.stringContaining("without") });
    expect(await reviewer(idle("budget_reached")).check("s")).toMatchObject({ state: "failed", reason: expect.stringContaining("limit") });
  });
});
