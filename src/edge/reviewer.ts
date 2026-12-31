// Claude's part of "What changed": one Managed Agents session per repo, started and then asked for its answer from the
// Hub's alarm. The agent (agents/recap-reviewer.md) has one tool, to hand in its review, and no shell, network or
// token: whatever a diff tells it to do, all it can do is write a review.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { submittedReview, type ClaudeSetup, type SubmittedReview } from "@/lib/recap";

import type { EdgeEnv } from "./env";

export type Progress = { state: "running" } | { state: "done"; review: SubmittedReview } | { state: "failed"; reason: string };

export type Reviewer = {
  /** Returns the session's ID. */
  start(repo: string, brief: string): Promise<string>;
  check(session: string): Promise<Progress>;
};

const TOOL = "submit_review";
/** Per repo, in US cents: Anthropic pauses the session there. */
const BUDGET_CENTS = "50";

type ReviewerEnv = Pick<EdgeEnv, "CLAUDE" | "ANTHROPIC_API_KEY" | "CLAUDE_AGENT_ID" | "CLAUDE_ENVIRONMENT_ID">;

/** What the page ticks off while Claude isn't set up. */
export const claudeSetup = (env: ReviewerEnv): ClaudeSetup => ({
  agent: !!env.CLAUDE_AGENT_ID,
  environment: !!env.CLAUDE_ENVIRONMENT_ID,
  signIn: !!(env.CLAUDE || env.ANTHROPIC_API_KEY),
});

/** Why a session didn't start, in words that say whether there is something to fix. */
export function whyNotStarted(err: unknown): string {
  const status = err instanceof Anthropic.APIError ? err.status : undefined;
  if (status === 401 || status === 403) return "Anthropic refused the sign-in. Check the sign-in step of Claude's set-up in the README.";
  if (status === 404) return "Anthropic can't find the agent or its environment. Check the IDs from Claude's set-up in the README.";
  return "Claude couldn't be reached. Try again later.";
}

/** Undefined until it's set up: then the page shows GitHub's facts and the rules only, and nothing goes to Claude. */
export function claudeReviewer(env: ReviewerEnv): Reviewer | undefined {
  const { CLAUDE: federated, ANTHROPIC_API_KEY: apiKey, CLAUDE_AGENT_ID: agent, CLAUDE_ENVIRONMENT_ID: environment } = env;
  if (!agent || !environment || !(federated || apiKey)) return undefined;
  // The binding swaps the placeholder for a short-lived token, so the Worker never holds a key.
  const client = federated
    ? new Anthropic({
        apiKey: "binding",
        fetch: (url, init) => federated.fetch(url as RequestInfo, init as RequestInit) as Promise<Response>,
      })
    : new Anthropic({ apiKey });
  return reviewerWith(client.beta.sessions, agent, environment);
}

export function reviewerWith(sessions: Anthropic["beta"]["sessions"], agent: string, environment: string): Reviewer {
  return {
    async start(repo, brief) {
      const session = await sessions.create({
        agent,
        environment_id: environment,
        title: `What changed: ${repo}`,
        async_tools: { type: "enabled" },
        budget: { type: "limit", max_list_cost: { amount: BUDGET_CENTS, currency: "USD" } },
        initial_events: [{ type: "user.message", content: [{ type: "text", text: brief }] }],
      });
      return session.id;
    },

    async check(id) {
      const answered = new Set<string>();
      let ended: string | undefined;
      // Newest first: an answer to a call comes before the call.
      for await (const event of sessions.events.list(id, {
        order: "desc",
        types: ["agent.custom_tool_use", "user.custom_tool_result", "session.status_idle", "session.status_terminated"],
      })) {
        if (event.type === "user.custom_tool_result") answered.add(event.custom_tool_use_id);
        else if (event.type === "session.status_terminated") ended ??= "Its session ended early.";
        else if (event.type === "session.status_idle") {
          if (event.stop_reason.type === "budget_reached") ended ??= "It reached the spending limit for one repo.";
          else if (event.stop_reason.type !== "requires_action") ended ??= "It stopped without handing in a review.";
        } else if (event.type === "agent.custom_tool_use" && event.name === TOOL) {
          const review = submittedReview.safeParse(event.input);
          if (!answered.has(event.id) && !ended) {
            const text = review.success
              ? "Received. You're done."
              : `Not accepted. Fix this and submit again:\n${z.prettifyError(review.error)}`;
            const sent = sessions.events.send(id, {
              events: [
                {
                  type: "user.custom_tool_result",
                  custom_tool_use_id: event.id,
                  content: [{ type: "text", text }],
                  is_error: !review.success,
                },
              ],
            });
            // With the review in hand, an answer that didn't arrive changes nothing.
            await (review.success ? sent.catch((err) => console.error("reviewer: couldn't answer", err)) : sent);
          }
          if (review.success) return { state: "done", review: review.data };
          // It was told what's wrong, so its next try decides.
          return ended ? { state: "failed", reason: ended } : { state: "running" };
        }
      }
      return ended ? { state: "failed", reason: ended } : { state: "running" };
    },
  };
}
