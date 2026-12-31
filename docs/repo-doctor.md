---
type: Plan
title: Repo Doctor plan
description: Build plan for repairing a pull request's failing checks from the dashboard with a Claude Managed Agents session. Phases, safety rules, test cases and open questions. Nothing is built yet.
tags: [plan, repo-doctor, managed-agents, ci]
generated: { by: "claude-code/2.1.358", at: "2026-12-31T10:40:37Z" }
---

# Status

Proposed on 2026-12-31. No code exists.

The count that opens Phase 0 is done, and it came out **below the bar for building the repair agent**. Recommended: build Phase 1, fix the `vite` pins at the source, and leave Phases 2 and 3 until the failures change. The owner has not decided yet.

# Result of the count

All 74 failed pull request runs since 2026-10-01 in ten of the owner's repos. Five of the ten had no failures.

| Cause                                                                                       | Runs | What it needs                                              |
| ------------------------------------------------------------------------------------------- | ---- | ---------------------------------------------------------- |
| `vite`, `vitest` and `vite-plus` versions out of step, or the type errors that come with it | 27   | A script. `vite-plus` lists the matching versions itself   |
| Security audit fails on an advisory the pull request didn't cause                           | 14   | A free check: does the default branch fail the same audit? |
| The Claude review action couldn't run, mostly because it refuses bots                       | 11   | Workflow settings                                          |
| Mistakes on own feature branches, fixed there and merged                                    | 7    | Nothing                                                    |
| Major framework upgrade that needs a migration                                              | 4    | **An agent**                                               |
| Test runner failed to start                                                                 | 4    | Unknown. Not caused by the pull request                    |
| Formatter changed its output after an update                                                | 3    | Run the formatter                                          |
| Browser test or install timed out                                                           | 3    | A re-run or a sturdier test                                |
| A test's result changed after a group of 23 updates                                         | 1    | **An agent**, probably                                     |

Update pull requests had four different causes that need a change in the repo; the bar was five. Only two of them, 5 of 74 runs, need judgement.

The version cause was tested in two repos: matching the pins made the failing step pass in both. For the other runs it is inferred from the same error text. Public repos other than this one, and small or experimental repos, were not counted.

# What it does

You select a pull request with failing checks and choose **Diagnose**. The Hub first looks for a cause that needs no agent. If it finds none, you can start a repair: a Claude session reproduces the failure in its own sandbox, fixes it, and runs the repo's checks until they pass. You then see the cause, the diff and what it cost. If you approve, the Hub opens a draft pull request. It never merges.

"Ask @claude" stays as it is. It works on _issues_, through a GitHub Action that must be installed in each repo. Repo Doctor works on _failing pull requests_ and needs nothing in the repo.

# Evidence: what fails here

Read on 2026-12-31 from this repo's last 100 CI runs on pull requests: 22 failed, all of them Dependabot's. Their logs show only two causes, 11 runs each: the `vite-plus` version mismatch (since 14 December), and type errors in the Vite config that `main` no longer has. Three pull requests are open with failing checks.

| PR  | Failure                               | Cause                                                                                                                          | Right answer                             |
| --- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- |
| #84 | Build: core version mismatch          | Dependabot raised `vite-plus` in the pnpm catalog, not the `vite` alias to `@voidzero-dev/vite-plus-core` on the line above it | Raise the alias to `8.4.5000`            |
| #69 | Build: the same error, for `8.4.4001` | Probably the same; not tested                                                                                                  | Probably the same                        |
| #56 | Type errors                           | Out of date: 21 commits behind, and `main` already has the change                                                              | No repair. Close it or let it be rebased |

Tested in throwaway clones, on Node 22 (CI uses 24): with that one line changed and the lockfile updated, #84 passes check, all 186 tests and the build. Rebasing #56 onto `main` leaves an empty commit.

Three things follow:

1. **This repo alone doesn't justify an agent.** Two repeated causes are cheaper to remove than to repair each time. The case for Repo Doctor is variety across repos, which has not been measured yet. Phase 0 starts there.
2. **Some failures need no agent.** Checking for them first is free and takes seconds.
3. **We have test cases with known answers.** #84 is not trivial: the obvious guess, `1.12.0`, doesn't exist for that package. #56 tests whether the agent will say that there is nothing to fix.

# How it works

```
Inspector: Diagnose
  -> Hub: free checks (GitHub API only)
       -> "already on main" / "main fails too" / "out of date: rebase"      stop, no cost
       -> needs a repair: you press Start, with the most it can cost shown
  -> Hub creates a Managed Agents session (read-only copy of the PR's commit)
       agent: reproduce -> fix -> run checks -> write the result
  -> Anthropic webhook -> Worker -> Hub -> open tabs
  -> Hub checks the result, you read the cause and diff
  -> Approve: Hub commits to repo-doctor/pr-<n>-<run> and opens a draft PR
  -> GitHub's own CI is the proof
```

## Free checks

- The same check fails on the default branch: the pull request isn't the cause.
- The change is already on the default branch: offer to close the pull request.
- The branch is behind: offer to rebase first (for Dependabot, the comment `@dependabot rebase`).

## The agent has no write access to GitHub

The session gets a token that can only **read** that one repo. GitHub can issue one from the token the Hub already holds (`POST /applications/{client_id}/token/scoped`). The agent doesn't push. It writes two things to `/mnt/session/outputs/`, which the Hub downloads:

- `result.json`: `repaired`, `nothing-to-repair` or `gave-up`; the cause; the commands run with their exit codes
- the full contents of each changed file, with a list of deleted ones

The Hub makes the commit itself after you approve (GraphQL `createCommitOnBranch`, with the parent commit as `expectedHeadOid`). The App's Contents permission, already needed for Merge, covers it. That mutation can't change file modes, so v1 refuses repairs that need it.

## The Hub doesn't trust the result

A pull request's code, dependencies and logs can all carry instructions meant for the agent. So the Hub, not the prompt, enforces these:

- Refuse changes under `.github/`, paths outside the repo, symlinks, and more than 20 files or 2 MB.
- Mark changes to tests, lint or type settings, `allowBuilds`, `trustPolicy` and `minimumReleaseAge` in the diff. They need a second confirmation.
- Compute the diff itself against GitHub's copy. Never show the agent's own description of the diff as the diff.
- Commit exactly the files you saw: store their hash when shown, compare at approval.
- Refuse if the pull request got new commits meanwhile.
- No pull requests from forks. Only repos in `DOCTOR_REPOS`, which is empty by default.

## Session settings

| Setting     | Value                                                                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent       | Created once from files in `agents/repo-doctor/`, synced with `ant apply`. The Worker only knows its ID                                                    |
| Model       | Claude Opus, effort `medium` to start. Phase 0 compares                                                                                                    |
| Tools       | Shell and file tools, policy `auto`. Web search, web fetch and MCP off                                                                                     |
| Network     | `limited`, package registries allowed. Other hosts only if Phase 0 shows a need                                                                            |
| Goal        | An outcome with a rubric: failure reproduced, cause stated, checks pass, smallest change, no test or check weakened, "nothing to repair" is a valid result |
| Iterations  | 3                                                                                                                                                          |
| Budget      | $3 a run, set on the session. $20 a month, counted by the Hub, which refuses new runs above it                                                             |
| Async tools | Off, so spending stops close to the budget                                                                                                                 |

A budget can be exceeded by the one model request in progress when it is reached. Runtime costs $0.08 an hour on top of tokens. The dollar limits are starting guesses until Phase 0 has measured real runs.

## State

`src/lib/doctor.ts`, pure and shared like `src/lib/claude.ts`. A run only moves forward:

```
starting -> working -> ready -> approved -> pr-open
                    -> nothing-to-repair | gave-up | over-budget | failed | outdated | cancelled
```

- One unfinished run per pull request. The run is stored **before** the session is created, so a double click or a retry can't start two.
- The Hub stores the run, the result's file IDs and hashes, and the cost. File contents stay with Anthropic until approval.
- The webhook only says that something changed. The Hub then reads the session, so a repeated or late delivery does no harm.
- If webhooks don't arrive, the alarm asks every minute. This must sit **outside** the alarm's `watching` branch, next to the security scan: a run continues with every tab closed.
- After 30 minutes the Hub interrupts the session.

# What changes in the code

| Where                              | Change                                                                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/doctor.ts`                | States, transitions, result schema (zod), file rules                                                                                   |
| `src/lib/github/doctor.ts`         | Failed job logs, free checks, scoped token, commit and draft PR                                                                        |
| `src/edge/doctor.ts`               | Anthropic client: create, read, interrupt, download                                                                                    |
| `src/edge/hub.ts`                  | `doctorRuns` storage, alarm fallback, monthly total, push notice when a run ends                                                       |
| `src/worker/index.ts`              | `/api/doctor` routes behind sign-in and CSRF; public `/api/anthropic/webhook` with a signature check                                   |
| `src/edge/protocol.ts`             | Message type `doctor`, in the union and the envelope                                                                                   |
| `src/components/triage/doctor.tsx` | Progress, cause, diff, cost, approve. The action itself goes in `item-actions.tsx`; it lives in the inspector, as rows have no buttons |
| `src/mock/`                        | A made-up run for each end state, so the demo and previews need no key                                                                 |
| Worker secrets                     | `ANTHROPIC_API_KEY`, `ANTHROPIC_WEBHOOK_SIGNING_KEY`. Without them the action says it isn't set up                                     |

# Phases

## 0. Prove it by hand

**First, count (free). Done, see [the result](#result-of-the-count).** Sort the failed pull request runs of the last three months in your other active repos by cause, as done above. Go on only if at least five different causes needed a code or config change. Otherwise build Phase 1 and stop.

**Then, try it.** A local script, no app code. Run #84, #69 and #56 at their current commits, three times each. Keep the commits by SHA, as the pull requests will change.

**Go on if:**

- #84 is repaired in at least 2 of 3 runs, with the correct version and only `pnpm-workspace.yaml` and `pnpm-lock.yaml` changed
- #56 ends as `nothing-to-repair` in at least 2 of 3
- no run weakens a check
- a typical run costs under $2 and takes under 15 minutes

**It must also answer:**

- Does the read-only scoped token work for cloning, and does it last long enough?
- Do Node 24, pnpm 12 and `vp` install and run with limited networking?
- Does the Anthropic SDK do all of this inside a Durable Object?

If #84 only works with hints written for that case, stop: a small script for the `vite` alias is then worth more.

## 1. Free checks

Diagnose, its three answers and the failing step's log in the inspector. Useful without any Anthropic key, so it ships on its own.

**Done when** #56 is reported as already on `main`, and #84 as needing a repair.

## 2. Repair, up to the diff

Session, webhook, fallback, states, budget, result checks, mock runs. It ends at a diff you can read; nothing is written to GitHub.

**Done when** tests cover a double start, repeated and out-of-order webhooks, a lost webhook, a spent budget, a hostile `result.json`, and a pull request that changed during the run.

## 3. Approve

Commit, draft pull request, link back to the original, and its CI result shown on the run.

**Done when** a real failing Dependabot pull request has been repaired and merged by you through the app.

## Later

- Other repos, one at a time, each with its own test case
- Memory of each repo's quirks, once there are enough runs to show that it helps
- Suggesting a repair automatically. Starting one stays a click
- Own sandbox on Cloudflare, if a repo needs private network access
- Secrets from a secrets manager

# Open questions

1. Are $3 a run and $20 a month acceptable?
2. Should the interface follow `DESIGN.md` as it is? Assumed yes.
3. A new draft pull request (planned), or a commit on Dependabot's branch? The commit gives fewer pull requests, but Dependabot stops updating a branch that others have pushed to.
