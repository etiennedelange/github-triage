# GitHub Triage

A single-user GitHub dashboard: a Vite + React SPA served by a Hono Worker on Cloudflare,
with a Durable Object (`src/edge/hub.ts`) as the only store and cache. See README for setup.

- `src/client/` is the browser app, `src/worker/index.ts` the Worker (auth, webhook, `/api/*`),
  `src/edge/` the Cloudflare side (Hub, auth, webhooks, live protocol), `src/lib/` shared logic.
- Tooling is Vite+ (`vp`): Vite, Vitest, Oxlint and Oxfmt, configured in `vite.config.ts` (tests in
  `vitest.config.mts`, kept apart so they run without workerd). Import test APIs from `vite-plus/test`.
- `pnpm demo` runs the app on fictional data (`src/mock/`), without a token.
- Cloudflare previews run on that same data (`MOCK_GITHUB` in `previews.vars`) and must work with no GitHub App or secrets.
  Previews inherit no vars or bindings: repeat a new binding under `previews`.
- `pnpm dev` runs the Worker and Durable Object in workerd via `@cloudflare/vite-plugin`.
- Don't share an in-flight promise between requests in the Worker or Durable Object: on
  Workers its I/O belongs to the request that started it, and other requests can hang.
- Checks: `pnpm check` (format, lint, types), `pnpm test`, `pnpm build`; CI (`.github/workflows/ci.yml`)
  runs the same on every PR and push to main. Format with `pnpm format`.
- `docs/` is an OKF v0.3 bundle: start at `docs/index.md`. New pages need `type`, `title` and `description`,
  and an entry in the index.
- `site/` is the marketing site: static Astro, its own package, on its own Worker (`github-triage-site`). It draws the tree with
  the app's code (`src/lib/`, `src/client/play-tree.ts`, `src/styles/theme.css`), so build it too (`cd site && pnpm install && pnpm build`)
  after changing those. When the app visibly changes, run `pnpm screenshots` and `pnpm screenshots:live` there and look at the pictures.
- Decisions are in `docs/decisions.md`. Don't reverse an accepted one without asking the owner; add new ones in the same commit.
