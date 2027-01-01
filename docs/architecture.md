---
type: Architecture
title: Architecture
description: Where code lives, how the Hub's queue and alarm work, what the Hub stores, and the live message rules.
tags: [architecture, durable-objects, realtime]
generated: { by: "claude-code/2.1.358", at: "2026-12-30T07:28:23Z" }
---

# Overview

A React SPA, a Hono Worker that serves it and its JSON API, and one Hub Durable Object per signed-in user. The README explains [how it fits together](../README.md#how-it-fits-together), [caching](../README.md#caching) and [realtime coverage](../README.md#realtime-coverage). This page covers what you need inside the code.

# Where code lives

| Path                       | Holds                                                                                                     |
| -------------------------- | --------------------------------------------------------------------------------------------------------- |
| `src/worker/index.ts`      | Every route. Nearly every `/api` route is one Hub call; their type is what the browser's client uses      |
| `src/edge/hub.ts`          | The Hub: tokens, stored snapshots, queue, alarm, WebSockets                                               |
| `src/edge/`                | What the Hub uses: webhook reduction (`events.ts`), targeted reads (`refetch.ts`), push, tokens, protocol |
| `src/lib/github/`          | GitHub calls: lists, details, scans and writes                                                            |
| `src/lib/`                 | Rules and schemas shared by both sides, mostly pure and tested                                            |
| `src/client/`              | Browser state: API hooks, URL, live news, sync                                                            |
| `src/marketing/`           | The landing page and the sign-in screen, outside the session                                              |
| `src/components/triage/`   | The interface                                                                                             |
| `src/mock/`                | A fake GitHub that stands in for `fetch` inside the Hub when `MOCK_GITHUB` is `1`                         |
| `agents/`, `environments/` | The reviewer's definition, synced to Anthropic with `ant apply`                                           |

Three rules live in one place each: which lists an item belongs in (`sectionsFor` in `src/lib/triage.ts`), which queue it is shown in (`src/lib/workbench.ts`), and what an action may be (`src/lib/actions.ts`).

# From webhook to screen

1. The Worker checks the signature, answers 202 and passes the event to the Hub of every user in `ALLOWED_USER_IDS`.
2. The Hub drops what its user can't read on GitHub (`access.ts`) and repeated deliveries, and `changesFor` reduces the event to what changed. Alerts are then read with the user's own token.
3. It updates stored scans, stars, workflow runs and Claude runs, and sends notifications. This happens with no tab open too.
4. With a tab open, it puts keys in a queue: a PR or issue, a repo's PRs, a default branch, or a whole list.
5. The alarm takes the keys that are due, reads them from GitHub in batches and broadcasts the results.

There is one alarm for the queue, the two-minute poll and the security scan. `schedule()` sets it to whichever is due first. The poll runs only while a tab is connected; a scan that has started runs to its end.

# Live messages

Message types are in `src/edge/protocol.ts`. `seq` goes up by one per broadcast, so a gap tells a tab that it missed something. On connecting, a tab sends when its snapshot was fetched, and the Hub answers `welcome`, or `resync` if something changed since. Both carry the build ID, so a tab from an older build knows it is out of date.

# What the Hub stores

| Keys                                                                                  | Hold                                                                                            |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `tokens`, `access`, `teams`, `localLogin`                                             | OAuth tokens, which repos you can read (a minute), your teams (a day), the login in local mode  |
| `inbox`, `activity`, `branches`, `workflows`, `workflowJobs`                          | Last good snapshots                                                                             |
| `inboxChangedAt`, `branchesChanged`, `lastEventAt`                                    | What makes a snapshot out of date                                                               |
| `securityReport`, `securityJob`, `alertsDuringScan`                                   | The last scan, a scan in progress, and alerts that changed while it ran                         |
| `recap:<days>`, `recapJob`, `recapPaths:<repo>`                                       | The last "What changed" per period, the one being made, and which files each review may link to |
| `starLog`, `followers`, `watchers`                                                    | Stars from webhooks, and who was seen before                                                    |
| `scores`, `scores:counts`                                                             | Score history, and what was open at the last reading                                            |
| `claudeRuns`                                                                          | Progress of "Fix with Claude" runs                                                              |
| `vapid`, `pushSubs`                                                                   | The notification key pair and the browsers subscribed                                           |
| `queue`, `nextPollAt`, `pollSince`, `told`, `seq`, `deliveries`, `graphqlPausedUntil` | Bookkeeping for the alarm, the broadcasts, repeated webhooks and the quota                      |
| `adopted`, `mockLog`                                                                  | Migration from Hubs that went by login, and changes made to the fake GitHub                     |

Signing out deletes the tokens, teams, snapshots, security scan and push subscriptions, and keeps the history. Snoozed and triaged items are not here: they are in the browser's `localStorage`.

# How "What changed" is made

1. `startRecap` stores an empty recap and a job. The alarm then reads repo after repo, three at a time (`src/lib/github/recap.ts`), saves and announces each as it finishes, pauses when it has other work, and runs the fixed rules on their diffs (`src/lib/recap.ts`).
2. If Claude is set up, a session starts for each changed repo while its diff is in memory (`src/edge/reviewer.ts`). The diff itself is never stored.
3. Every ten seconds the alarm asks the sessions for their answer, for up to 20 minutes. A repo without a review says why.

What Claude returns is untrusted, since it has read text from strangers. It is checked against a schema, shown as plain text, only adds to the rules' flags, and links only to files that are in the diff.
