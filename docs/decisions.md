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
- **Status:** accepted, as a trial in this repository
- **Decided by:** owner
- **Decision:** Dependabot puts minor and patch security fixes in the `security` group, and a workflow turns on auto-merge for that group only. Major versions, regular updates and fixes that fail CI are merged by hand. The workflow uses GitHub's temporary token, not a stored one.
- **Why:** Security fixes that passed CI waited for a person, some for weeks. A merge also deploys, so a fix can go live before anyone has looked at it; the owner accepts that for these updates.
- **Affects:** `.github/workflows/auto-merge-security.yml`, `.github/dependabot.yml`. Needs **Allow auto-merge** in the repository settings and `ci` as a required check on `main`.

## D-007: A workflow matches the Vite core on Dependabot's pull requests

- **Date:** 2026-12-31
- **Status:** accepted, as a trial in this repository
- **Decided by:** owner asked for a safe permanent fix; proposed by Claude
- **Decision:** When a Dependabot pull request changes `pnpm-workspace.yaml`, a workflow sets `vite` (and `vitest`, where pinned) to the versions `vite-plus` asks for, updates the lockfile, commits that to the pull request and starts CI. The commit goes through the GitHub API, which signs it, because `main` requires signed commits. It uses GitHub's temporary token and never merges.
- **Why:** Dependabot treats `vite-plus` and its core as unrelated packages, so its updates couldn't build. This was the most common cause of failing pull requests across the owner's repositories, and stopped one app's deploys. A script to run by hand would be forgotten. Renovate can group the two, but it means giving another app write access.
- **Affects:** `.github/workflows/match-vite-plus.yml`, `scripts/match-vite-plus.ts`, `.github/workflows/ci.yml`
