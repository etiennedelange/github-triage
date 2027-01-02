---
type: Decision Log
title: Decision log
description: Numbered decisions about this repository, with who decided, why and what each affects.
tags: [decisions, history]
generated: { by: "claude-code/2.1.358", at: "2026-12-30T07:28:23Z" }
---

# Decision log

## D-001: Project docs are an Open Knowledge Format (OKF) v0.3 bundle in docs/

- **Date:** 2026-12-30
- **Status:** accepted
- **Decided by:** owner
- **Decision:** `docs/` is an OKF v0.3 bundle: Markdown files with YAML frontmatter, listed in `docs/index.md`.
- **Why:** The owner wants a standard format that agents can read.
- **Affects:** `docs/`, `AGENTS.md`

## D-006: Minor and patch security fixes merge themselves once CI passes

- **Date:** 2026-12-31
- **Status:** accepted, as a trial in this repository; extended to regular updates by D-011
- **Decided by:** owner
- **Decision:** Dependabot puts minor and patch security fixes in the `security` group, and a workflow turns on auto-merge for that group only. Major versions, regular updates and fixes that fail CI are merged by hand. The workflow uses GitHub's temporary token, not a stored one.
- **Why:** Security fixes that passed CI waited for a person, some for weeks. A merge also deploys, so a fix can go live before anyone has looked at it; the owner accepts that for these updates.
- **Affects:** `.github/workflows/auto-merge-updates.yml`, `.github/dependabot.yml`. Needs **Allow auto-merge** in the repository settings and `ci` as a required check on `main`.

## D-007: A workflow matches the Vite core on Dependabot's pull requests

- **Date:** 2026-12-31
- **Status:** accepted, as a trial in this repository
- **Decided by:** owner asked for a safe permanent fix; proposed by Claude
- **Decision:** When a Dependabot pull request changes `pnpm-workspace.yaml`, a workflow sets `vite` (and `vitest`, where pinned) to the versions `vite-plus` asks for, updates the lockfile, commits that to the pull request and starts CI. The commit goes through the GitHub API, which signs it, because `main` requires signed commits. It uses GitHub's temporary token and never merges.
- **Why:** Dependabot treats `vite-plus` and its core as unrelated packages, so its updates couldn't build. This was the most common cause of failing pull requests across the owner's repositories, and stopped one app's deploys. A script to run by hand would be forgotten. Renovate can group the two, but it means giving another app write access.
- **Affects:** `.github/workflows/match-vite-plus.yml`, `scripts/match-vite-plus.ts`, `.github/workflows/ci.yml`

## D-008: The ws override is temporary, and a weekly check says when to remove it

- **Date:** 2026-12-31
- **Status:** accepted until Cloudflare's tools stop pinning `ws` 8.23.1
- **Decided by:** owner asked to be told instead of having to check; proposed by Claude
- **Decision:** An override replaces `ws` 8.23.1, and only that exact version, with 8.23.4. Every Monday a workflow reads the latest `miniflare` and `@cloudflare/vite-plugin` from npm. Once neither asks for 8.23.1, it opens one issue, assigned to the owner, to remove the override. It installs nothing and changes no code.
- **Why:** `ws` 8.23.1 has four high advisories, fixed in 8.23.2 and 8.23.4. Updating Cloudflare's tools is the proper fix, but on this date their latest releases still pinned 8.23.1. WebSockets through `wrangler dev` and the Cloudflare Vite plugin's dev server were tested with 8.23.4.
- **Affects:** `pnpm-workspace.yaml`, `.github/workflows/watch-ws-pin.yml`. The owner's other repositories with the same override rely on this one reminder.

## D-009: One button merges the updates that are safe, one per repository at a time

- **Date:** 2026-12-31
- **Status:** accepted; merges only if the app has write access, which the owner chose not to give (D-011)
- **Decided by:** owner asked for the button; the rules were proposed by Claude
- **Decision:** "Safe updates" covers Dependabot's minor and patch updates that passed every check. The Worker decides, and decides again right before each merge. A commit by anyone but Dependabot, GitHub Actions or a merge of the base branch by the owner holds an update back. At most one update is merged per repository; the others have their checks run again on top of it first. Minor versions below 1.0 are included, as in D-006, and pointed out in the dialog.
- **Why:** Merging bot updates one by one was the owner's largest routine chore. Two updates can each pass alone and break together, so none is merged on checks that ran without an earlier update. Merging can deploy, so the list is shown first and each update can be left out.
- **Affects:** `src/lib/updates.ts`, `src/lib/github/updates.ts`, `src/components/triage/dialogs.tsx`

## D-010: "What changed" takes facts from GitHub and judgement from a managed agent

- **Date:** 2026-12-31
- **Status:** accepted
- **Decided by:** owner asked for GitHub's API where possible and a managed agent otherwise; details proposed by Claude
- **Decision:** Commits, CI and alerts come from GitHub's API, and fixed rules flag risky changes. A Managed Agents session per repo then reads the diff. The agent has one tool, to hand in its review, and can't remove a flag. It is off until configured, runs only when asked, and signs in with Workload Identity Federation or, failing that, a stored key.
- **Why:** Facts and rules are free, repeatable and work without Claude. Reading a diff for meaning needs a model, but diffs hold text from strangers, so the agent gets nothing it could misuse. Private code only leaves GitHub once the owner has set this up.
- **Affects:** `src/lib/recap.ts`, `src/lib/github/recap.ts`, `src/edge/reviewer.ts`, `src/edge/hub.ts`, `agents/`, `environments/`

## D-011: The app stays read-only on code, and regular updates merge themselves

- **Date:** 2026-12-31
- **Status:** accepted, as a trial in this repository
- **Decided by:** owner
- **Decision:** The GitHub App keeps read-only access to Contents. Dependabot's grouped minor and patch npm updates get auto-merge, like the security fixes in D-006. A regular update also needs a known size and no new maintainer. Major versions and updates to GitHub Actions are merged by hand. Without write access, "Safe updates" lists what could be merged and links to it.
- **Why:** To merge from the app, it needs standing write access to every repository it's installed on, so a break-in or a bad package could change code everywhere. The workflow's token covers one repository and ends with the job. Regular updates are at least seven days old before Dependabot offers them. A merge also deploys, so an update can go live before anyone has looked at it.
- **Affects:** `.github/workflows/auto-merge-updates.yml`, `.github/dependabot.yml`, `src/components/triage/dialogs.tsx`

## D-012: An update that adds a known vulnerability waits for a person

- **Date:** 2026-12-31
- **Status:** accepted
- **Decided by:** owner asked for the check; details proposed by Claude
- **Decision:** "Safe updates" and auto-merge both hold an update that brings in a package with a known vulnerability. One the old version already had doesn't count, except for a GitHub Action in a private repository: only its new version is looked up, so it's held either way. An update that can't be checked is held too. GitHub's dependency comparison answers for public repositories. It refuses private ones without a paid plan, so there the app compares pnpm and npm lockfiles itself and asks GitHub's public advisories, malware included, about the new packages. Each lookup also asks about an old package that is certainly listed; if that one doesn't come back, the lookup counts as failed. Auto-merge checks again when Dependabot changes the pull request, and turns itself off if needed.
- **Why:** An update with green checks brought two vulnerable packages into one of the owner's repositories. Holding known problems the old version shares would block updates that only make things better.
- **Affects:** `src/lib/github/vulnerable.ts`, `src/lib/updates.ts`, `.github/workflows/auto-merge-updates.yml`

## D-013: The landing page and sign-in screen are separate pages in the same Worker

- **Date:** 2027-01-01
- **Status:** accepted
- **Decided by:** owner asked for the landing page, sign-in screen and tour; the structure was proposed by Claude
- **Decision:** `welcome.html` and `signin.html` are built beside the app's `index.html`, and the Worker serves them without a session. Built files under `/assets/` are public too. Signed out, `/` shows the landing page; any other page goes to `/signin`. That the tour was seen is kept in the browser.
- **Why:** One deployment and one set of components, so the landing page can't drift from the app, and previews show all of it. The source is public already, and data only comes from `/api`, which still needs a session.
- **Affects:** `src/worker/index.ts`, `src/edge/auth.ts`, `src/marketing/`, `src/components/triage/tour.tsx`, `vite.config.ts`

## D-014: Each user sees only their own data, and GitHub decides what that is

- **Date:** 2027-01-01
- **Status:** accepted
- **Decided by:** owner asked that no user ever sees another's details; the rules were proposed by Claude
- **Decision:** Sessions, the allowlist and Hubs go by GitHub user ID instead of login. A Hub keeps or shows nothing of a webhook until GitHub has said, for its own user's token, that they can read the repo; no answer means no. Security alerts are always read with that token, never taken from the webhook. A Hub that went by login hands its history over only if its own token belongs to the same ID.
- **Why:** Webhooks went to every allowed user, whatever they could read. A login can be given up and taken by someone else, who would have got in. Keeping our own copy of GitHub's permissions would go out of date, so GitHub is asked, at most once a minute per user.
- **Affects:** `src/edge/access.ts`, `src/edge/env.ts`, `src/edge/auth.ts`, `src/edge/hub.ts`, `src/worker/index.ts`, `src/client/user.ts`, `src/edge/isolation.test.ts`, `wrangler.jsonc`

## D-015: People run their own copy, on their computer first

- **Date:** 2027-01-01
- **Status:** accepted
- **Decided by:** owner chose the local version, free and with sponsorship; the way it runs was proposed by Claude
- **Decision:** There is no hosted version to sign up for. `local/cli.mjs` runs the built Worker and Hub in workerd, through miniflare, on `127.0.0.1`. Hosting a copy on Cloudflare stays possible.
- **Why:** People won't give a stranger's server access to their private code, and the owner doesn't want to pay for others' use. Running the same build keeps one code base; the price is a runtime of about 150 MB. A shared GitHub App wouldn't help, as its owner can reach every repo it's installed on.
- **Affects:** `local/`, `scripts/pack.ts`, `src/marketing/`, `src/worker/index.ts` (the live connection now always needs the app's own origin), README

## D-016: A read-only token is the recommended way in

- **Date:** 2027-01-01
- **Status:** accepted
- **Decided by:** owner; how the app asks for it, and how it reads hidden checks, were proposed by Claude
- **Decision:** The local version asks for a fine-grained token when it starts and links to GitHub's form with read access filled in. It isn't saved. The GitHub CLI's sign-in is only used when asked for: with `--gh`, or by pressing Enter at the question. Checks that GitHub hides from such a token are read from the Actions runs and from whether GitHub would merge the pull request cleanly; what neither settles is "Not visible", and never counts as ready to merge.
- **Why:** The CLI's token can change every repo its owner can. The owner didn't want to give that to a sandbox, and others won't want to give it to an app they don't know. GitHub doesn't offer the Checks permission for these tokens, and one hidden result would otherwise fail a whole list.
- **Affects:** `local/`, `src/lib/github/checks.ts`, `src/lib/github/http.ts`, `src/marketing/welcome.tsx`, README

## D-017: The license is MIT

- **Date:** 2027-01-02
- **Status:** accepted
- **Decided by:** owner
- **Decision:** MIT replaces FSL-1.1-MIT, for all of the code. Sponsorship is through GitHub Sponsors.
- **Why:** The owner wants the app to be fully open source. The AGPL was tried the same day and dropped: it also allows others to host the app for money, and breaches are hard to find. Under MIT anyone may host or sell it, as long as the copyright notice stays in.
- **Affects:** `LICENSE.md`, `package.json`, `.github/FUNDING.yml`, `src/marketing/welcome.tsx`, README

## D-018: The app is called Refinery

- **Date:** 2027-01-02
- **Status:** accepted
- **Decided by:** owner
- **Decision:** "GitHub Triage" becomes "Refinery", and the npm package and its command `repo-refinery`, as `refinery` is taken. The repository, the Worker (`github-triage`), its address and the GitHub App keep their names for now.
- **Why:** GitHub doesn't want other products to start with its name. Raw activity goes in, prioritised work comes out. Other software is called Refinery too (a website builder, malware analysis, AI training data), but a web search found none that does this. Renaming the Worker would make a new one with an empty Durable Object, so the history would be lost.
- **Affects:** the pages, `package.json`, `local/`, README, `docs/todo.md`
