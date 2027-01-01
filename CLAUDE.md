@AGENTS.md

## Keep the landing page and the tour up to date

Every update that adds, changes or removes something people see or can do must also update, in the same change:

- **The landing page** (`src/marketing/`): its text, its example inbox and its screenshots (`pnpm screenshots`).
- **The tour** (`src/components/triage/tour.tsx`): its steps, their text and what they point at. Keep it to five steps at most.

If one of them needs no change, say so and why.
