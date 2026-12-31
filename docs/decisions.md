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
