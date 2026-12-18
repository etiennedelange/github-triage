# Plan: the triage garden

Status: built, 2026-12-18. Phases 0–5 are done on branch `claude/youthful-mendel-x86mzc`, each
followed by a review. Where the build differs from this plan:

- **Phase 1:** the sketch engine is copied into `src/sketch/` with its tests, not shared as a
  package. A package needs a registry or a monorepo; copying keeps the two apps independent.
- **Phase 0's planet board** stays a design idea; the garden is the flat ground view.
- **Claude** is off by default and is switched on in the status bar. The Hub tends only while a tab
  is open (its alarm runs then), so the morning walk is written at the first visit after 06:00.
  It asks at most 3 questions per 5 minutes and 150 a day, puts a failing job off for an hour,
  and fences GitHub text so it can't close the prompt's `<data>` tags. A species you set by hand
  isn't built yet.

## Idea

Everything on GitHub that's waiting on you, drawn as a garden you tend. Each repo is a bed and each
pull request, issue and alert is something growing in it. A healthy garden is calm white pencil on
dark paper. What needs you stands out: it wilts, tangles, ripens or gets pests, and colour (rare on
this paper) appears only there. When a webhook arrives, that one plant changes in front of you, as
rows change today.

The look comes from the portfolio's design system, "ed. sketchbook"
(https://claude.ai/artifact/DHjAov1DSzLkKqSMFDBBYY, built from the portfolio's `src/styles.css`),
and its sketch engine (`src/sketch/engine.ts` in `etiennedelange/portfolio`): every drawing is a
function returning strokes, redrawn with a little jitter ("boil") through a pencil filter.

## Decisions (owner, 2026-12-18)

- **It lives inside github-triage.** It keeps the sign-in, the Hub Durable Object, the webhooks,
  the live protocol and Web Push as they are. The garden is a new way to show the same data.
- **The garden is on top; the list is on demand.** The panels stay, complete, behind a toggle.
- **The whole app takes the sketchbook style**, not only the garden: the Nord colours, IBM Plex and
  the shadcn look go.

## What doesn't change

- What's fetched, when, and how it's cached (`src/edge/hub.ts`, `src/lib/github/`).
- The live protocol (`src/edge/protocol.ts`): the garden listens to the same `item`, `gone`,
  `alert`, `alert-gone`, `activity`, `branches` and `claude` messages as the panels.
- The urgency order of "Waiting on you" (`WaitingOnYou` in `live-inbox.tsx`): the garden uses the
  same ranking to decide what stands out most.
- Fix with Claude, notifications, the repo filter in the URL, the only write being the `@claude`
  comment.
- Speed. Triage is about seeing what needs you in a second. If the garden ever makes that slower
  than the list, the garden is wrong.

## The garden

### What grows

| Data                              | Drawn as                                                            |
| --------------------------------- | ------------------------------------------------------------------- |
| a repo                            | a bed, labelled by hand; its species per repo (phase 5)             |
| review requested from you         | a closed bud, leaning toward you                                    |
| your PR: checks failing           | wilting, head down (danger)                                         |
| your PR: merge conflict           | tangled in vines                                                    |
| your PR: changes requested        | tied to a stake                                                     |
| your PR: approved, ready to merge | ripe fruit (the one warm colour)                                    |
| your PR: awaiting review / draft  | a growing stem / a seedling                                         |
| PR size (`additions + deletions`) | plant height, capped                                                |
| incoming PR from someone else     | a plant with a small tag: someone else planted it                   |
| Dependabot PR                     | a bee by the plant                                                  |
| security alert                    | a pest on the bed: aphid (low) to beetle (critical, in red)         |
| unassigned issue                  | a weed                                                              |
| issue assigned to you             | a weed with a ribbon: yours to pull                                 |
| stale item (14+ days untouched)   | dusty, greyer line                                                  |
| stale branch                      | dry stalks and leaves at the edge of the bed, to rake up            |
| new star, watcher, follower       | a bird or butterfly passing; gone after a day                       |
| Fix with Claude run               | a gardener figure at the weed: asked, working, branch, PR opened    |
| nothing waiting on you            | an empty, tidy garden and a note saying so: a trustworthy all-clear |

Every state is told by **shape first**, colour second, so it reads without colour and for colour
blind eyes.

### Layout

- Beds are ordered by urgency, most urgent top left, using the same ranking as "Waiting on you".
- Within a bed, plants are ordered the same way. A bed shows at most ~12 plants; the rest are a
  seed packet saying "+14 more", which opens the list filtered to that repo.
- The repo filter (`?repo=`) zooms into one bed and draws it large.
- Positions are stable: a plant keeps its spot between visits (seeded by its URL), and a live
  change redraws it in place rather than reshuffling the garden.

### Interaction

- Hover or focus a plant: a sketched card with the row as the list shows it (title, repo, age,
  checks, latest comment) and its actions, including Ask @claude on issues.
- Click: open it on GitHub, as a row does.
- Keyboard: every plant is a link in the tab order, in urgency order; `j`/`k` move between plants;
  `l` opens and closes the list; `1`–`8` open the list at that panel; `/` and `r` stay.
- Screen readers: each plant's label says what it is and its state ("PR 42 in notes, checks
  failing"). The "Waiting on you" line stays above the garden as text.
- Reduced motion: nothing boils or grows; each change is shown complete.

### The list on demand

A "show the list" button under the garden (and `l`) opens the existing panels below it, restyled.
The choice is remembered. A deep link to a panel (`#review`, `#security`…) opens the list there.

### Live changes

A live `item` message redraws one plant with the engine's `morph()`: a bud opens, a wilted plant
stands up when checks pass, fruit is picked (fades) when a PR merges. `gone` and `alert-gone` take
the plant out. A webhook burst animates only the plants it touches.

### Performance

The portfolio redraws every drawing on each boil tick. A garden can hold a hundred plants, so here
each plant's four boil frames are computed once per state and cached as path strings; a tick only
swaps which frame is shown. Plants off screen don't tick.

## The sketchbook style for the whole app

- Colours, type and paper from the design system: dark paper by default and light as the second
  paper; JetBrains Mono for reading, Courier Prime for labels and buttons, Caveat for handwritten
  notes; pencil strokes for borders, underlines and icons instead of lucide icons.
- Status colours map onto the design system's few colours: orange for "needs you", red only for
  danger (failing checks, critical alerts), lilac and teal sparingly. Every pairing checked for
  contrast on both papers.
- `src/styles/brand.css` is generated by `brand.py` from the owner's `personal-context` repo.
  Either that generator gains a sketchbook theme, or `brand.css` is replaced by hand-written tokens
  and the header comment says so (open question 2).
- shadcn components (`src/components/ui/`) are restyled, not replaced, so behaviour and
  accessibility stay.
- Update `DESIGN.md` and the screenshots to match.

## Sharing the sketch engine

The portfolio's principle is "one source of truth: exported, not copied". So the engine's general
part (RNG, strokes, hatching, `draw`, `morph`, the pencil filter) moves into a small package both
apps install: its own repo, installed from GitHub by tag (pnpm `github:` dependency). The
portfolio's scene drawings (lamp, desk, hill) stay in the portfolio; the garden's plants live here.
The design system artifact is re-synced when the package's styles change.

## Claude in the garden

This is a single-user app behind sign-in, so nothing Claude writes is read by strangers. The
guardrails are lighter than the portfolio plan's, but these hold:

- **Claude never writes to GitHub** and never acts on its own. Its output is advice and drawings.
- **Recipes, never pictures:** drawings are chosen from a fixed vocabulary and drawn by the engine.
  Nothing Claude returns becomes markup.
- **It runs in the Hub**, from webhooks and the Hub's alarm, never inside a page request. Answers
  are stored in Durable Object storage, keyed by the item and its `updatedAt`, so nothing is asked
  twice. (AGENTS.md: no in-flight promise shared between requests.)
- **Private code and text go to Anthropic's API** (issue bodies, check logs). It is the owner's own
  data in the owner's own tool, but it's a choice: one setting turns all of it off, and the garden
  works fully without it.
- **One key for this app** (`wrangler secret put ANTHROPIC_API_KEY`) in its own Console workspace
  with a monthly spend limit. Without the key, every feature is skipped.
- Structured output with a JSON schema on every call; answers that don't validate are dropped.

Features, in build order:

1. **A species for each repo.** Claude reads the README, manifest and description and picks a plant
   from the vocabulary (fern, cactus, sunflower, vine, money tree…) plus one detail. A species you
   set by hand wins. Asked once per repo and when its README changes.
2. **Why it's wilting.** For a PR with failing checks: the failing job's name and the last ~200
   lines of its log go in, one line comes out ("lint: unused import in hub.ts"), shown on the
   plant's card. Asked once per failing commit.
3. **The morning walk.** Once a day (the Hub alarm, first tick after 06:00 in the owner's time
   zone), a short handwritten note on the garden's gate: what changed overnight and what to tend
   first. Built from the data already in the Hub, not from new GitHub calls.
4. **Weeding suggestions.** For unassigned issues: a suggested label, "probably a duplicate of
   #12", or "good one for @claude". Shown on the card as a suggestion you act on yourself.

Models: proposed Sonnet (`claude-sonnet-5-5`) for species and the morning walk, Haiku
(`claude-haiku-5-5`) for the high-volume wilt lines and weeding (open question 4).

## Phases

0. **Design.** Draw the garden on the design canvas with the ed. sketchbook design system: the
   plant states above, a bed, the card, the list toggle, both papers. Hand-draw three real repos'
   beds from today's data. If it doesn't read at a glance, change the drawings before any code.
1. **The shared sketch engine package**, with the portfolio switched to it and its tests passing.
2. **The sketchbook restyle of the list.** The app works exactly as now, in the new style. This
   ships on its own.
3. **The garden**, from the data the client already has, with the list behind the toggle.
4. **Live changes** in the garden: morphs on `item`, `gone` and `alert` messages.
5. **Claude**, one feature at a time in the order above, each behind the setting.

## Tests

- A pure `gardenFor(inbox, alerts, branches, activity)` in `src/lib/garden.ts` that maps the data
  to beds and plant states, unit tested: every state in the table, urgency order, the per-bed cap,
  stable positions, the repo filter.
- The same ranking as `WaitingOnYou`: one function used by both, tested once.
- Playwright: the garden renders and every plant is reachable by keyboard and labelled; `l` and
  `1`–`8` open the list; reduced motion shows no animation; an axe run on both papers; a live
  `item` message changes only its plant.
- Claude: schema validation, nothing asked twice, the off setting sends nothing, the app is
  unchanged without a key.

## Out of scope

Claude acting on GitHub by itself, a garden for more than one account, a public or shared view of
the garden, and images or SVG written by Claude.

## Open questions

1. **The sketch engine package:** a new repo for it (recommended), or the package kept inside the
   portfolio repo and installed from a subfolder?
2. **`brand.css`:** teach `brand.py` a sketchbook theme, or replace the file by hand here?
3. **How much fits?** A bed cap of ~12 plants is a guess; phase 0 decides it with real data.
4. **Models and spend** for the Claude features, and the monthly limit.
5. **The portfolio:** the portfolio's own plan for Claude doodles
   (`docs/plans/2026-12-18-ai-sketchbook.md` there) is on hold while this is built. Could a
   read-only, anonymised garden later appear on the portfolio's desk?
