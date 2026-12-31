---
okf_version: "0.3"
title: GitHub Triage docs
description: How the GitHub Triage dashboard is built inside. Use it before changing the Worker, the Hub Durable Object or the browser app.
---

# Concepts

- [Architecture](architecture.md) - Where code lives, how the Hub's queue and alarm work, what the Hub stores, and the live message rules.
- [Decision log](decisions.md) - Numbered decisions about this repository, with who decided, why and what each affects.
- [Repo Doctor plan](repo-doctor.md) - Proposed, not built: repairing a pull request's failing checks with a Claude session. Phases, safety rules and test cases.

# Outside this bundle

- [README](../README.md) - What is on screen, set-up, deploying, routes, caching, scans and realtime coverage.
- [Design system](../DESIGN.md) - Colours, type and the rules the interface follows.
- [Security policy](../SECURITY.md) - How to report a vulnerability.
- [AGENTS.md](../AGENTS.md) - Tooling, checks and pitfalls for changing the code.
