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

## D-002: Repo Doctor is a feature of this app and runs on Claude Managed Agents

- **Date:** 2026-12-31
- **Status:** rejected, see D-005
- **Decided by:** owner; proposed by Claude
- **Decision:** Repairs start from a pull request in the dashboard and run in Anthropic's cloud sandbox, not in a separate app or a sandbox on Cloudflare.
- **Why:** The Hub already knows what fails and has the live updates. A hosted sandbox means no container to run.
- **Affects:** [Repo Doctor plan](repo-doctor.md)

## D-003: The repair agent can't write to GitHub

- **Date:** 2026-12-31
- **Status:** rejected, see D-005
- **Decided by:** owner; proposed by Claude
- **Decision:** The session gets a read-only token for one repo and hands over files. The Hub checks them and, after approval, commits them and opens a draft pull request.
- **Why:** Pull request code and logs are untrusted input. Limits in the Hub hold even if the agent is misled.
- **Affects:** [Repo Doctor plan](repo-doctor.md)

## D-004: Free checks come before a paid repair, and every repair starts with a click

- **Date:** 2026-12-31
- **Status:** rejected, see D-005
- **Decided by:** owner; proposed by Claude
- **Decision:** The Hub first looks for causes that need no agent. Nothing starts a paid run automatically.
- **Why:** One of the three failing pull requests on 2026-12-31 needed no repair at all. Claude reviews were made opt-in for the same reason (#82).
- **Affects:** [Repo Doctor plan](repo-doctor.md)

## D-005: Repo Doctor is not built

- **Date:** 2026-12-31
- **Status:** accepted
- **Decided by:** owner
- **Decision:** Neither the repair agent nor the free checks are built. Pull requests are reviewed by adding the `claude-review` label, and the Claude session that opened the pull request fixes what the review finds. Dependabot updates are handled as they come.
- **Why:** The label already does this job. Only about 5 of 74 failed runs needed an agent's judgement.
- **Affects:** [Repo Doctor plan](repo-doctor.md), D-002, D-003, D-004
