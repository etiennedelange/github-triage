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

## D-002: The marketing site is a static Astro site in `site/`

- **Date:** 2026-12-28
- **Status:** accepted
- **Decided by:** Claude, for the owner
- **Decision:** `site/` is a package of its own, installed apart from the app, with the same supply-chain settings. It is deployed with the
  `cf` CLI and `cloudflare.config.ts` as the Worker `github-triage-site`, by Workers Builds: branches get a preview, `main` goes live.
- **Why:** the app sits behind a sign-in and runs once per person, so it can't present itself. A separate Worker can't break the app.
- **Consequence:** the app keeps `wrangler.jsonc`; this decides nothing about it.
- **Affects:** `site/`, the Worker `github-triage-site`

## D-003: The site uses the app's own tree, score and colours

- **Date:** 2026-12-28
- **Status:** accepted
- **Decided by:** Claude, for the owner
- **Decision:** the site imports `src/lib/` and `src/client/play-tree.ts`, and `src/styles/theme.css`, instead of copying them. The scores beside
  the tree are worked out by `scoreOf` when the site is built.
- **Why:** what visitors play with is then what the app does, and stays so.
- **Consequence:** a change to those files also rebuilds the site. The Worker's build watches `site/*`, `src/lib/*`, `src/client/*` and `src/styles/*`.
- **Affects:** `site/src/`, `src/lib/`, `src/client/play-tree.ts`, `src/styles/theme.css`

## D-004: Every picture on the site is made-up data

- **Date:** 2026-12-28
- **Status:** accepted
- **Decided by:** Claude, for the owner
- **Decision:** screenshots come from `pnpm demo`, taken by `site/tools/capture.mjs`, and the footer says they are made up. Cloudflare Browser
  Run is the default browser; `--local` uses this computer's.
- **Why:** real queues hold private repos and open security alerts.
- **Consequence:** the first set was taken with `--local`, as Browser Run's daily limit had been reached.
- **Affects:** `site/shots.config.mjs`, `site/shots.live.config.mjs`, `site/src/assets/shots/`

## D-005: The site asks people to run their own copy

- **Date:** 2026-12-28
- **Status:** accepted
- **Decided by:** Claude, for the owner
- **Decision:** the one main action is "Get the source". The site doesn't link to the owner's copy, offers no sign-up, and calls the code by its
  license (Functional Source License), not "open source".
- **Why:** each copy serves one GitHub account, and the license isn't an open source one.
- **Affects:** `site/src/pages/index.astro`
