---
name: github-triage
description: What needs you across your GitHub repos, most urgent first.
colors:
  light:
    { ground: "#f6f7f9", panel: "#ffffff", highlight: "#e9ecf1", line: "#d8dde5", fg: "#11161d", fg-body: "#3b4553", fg-subtle: "#535e6e" }
  dark:
    { ground: "#0d1117", panel: "#131720", highlight: "#1e2530", line: "#252c38", fg: "#e9edf3", fg-body: "#b9c2cf", fg-subtle: "#98a3b3" }
  tones-light: { crimson: "#b91c28", amber: "#855000", blue: "#0b5cc4", emerald: "#0d6b3a", violet: "#6438c4", slate: "#535e6e" }
  tones-dark: { crimson: "#ff7b75", amber: "#eaa94a", blue: "#6bb0ff", emerald: "#4ec583", violet: "#b99bff", slate: "#98a3b3" }
typography:
  sans: "IBM Plex Sans: everything you read"
  mono: "IBM Plex Mono: numbers, repo slugs, paths, branches, diffs, quotas, keys"
  title: { size: "20px", weight: 600, tracking: "-0.01em" }
  row: { size: "15px", weight: 500 }
  body: { size: "14px", weight: 400, line: "24px", color: "fg-body" }
  detail: { size: "13px", weight: 400 }
  small: { size: "12px", weight: 400 }
  diff: { size: "11px", weight: 400 }
radius: "5px"
---

# Design system: GitHub Triage

This app's own look. It doesn't follow the personal brand; `src/styles/theme.css` holds every colour and font.

## North star

An inbox you empty from the top, and one page for how it is going (Health). Three panes: where to look (rail), what needs you (stream), and the one thing you're on with its buttons (inspector). Dark is the default; light is a full second theme, not an inversion.

## The look: one sheet with a diff gutter

- **Colour is ink, not fill.** A queue's heading, its icon and the thin line beside each row carry its urgency. No filled blocks of colour: only the main action on an item is solid.
- **Numbers sit in a gutter**, right-aligned like a diff's line numbers, so you can scan for one. Things without a number show their kind there instead.
- **One sheet, no cards.** Rows, their hairlines and the blue wash on the selected one fill the pane from the rail to the inspector; only what's in them is inset. Health is a page you read, so it keeps a centred column.
- **States are words, not pills.** Boxes are for things you can press. The first action on a row has one; the others are words until you point at them.
- **Details never break mid-word.** A row's detail line drops what doesn't fit; your own repos go by name alone, and other repo names are cut from the start, so the owner goes before the name. The demo data has short and long names to test this.
- **Space separates details**, not dots. Labels are in sentence case.
- **IBM Plex**, Sans and Mono: one sober family drawn for technical work, so slugs and hashes sit naturally beside the text.

## The tree

Health is a tree, and it's the logo. `src/lib/tree.ts` grows it from the score at two sizes: with every leaf on Health, and with only its main limbs and a few big leaves everywhere else, so it reads at 16 px. "Not checked yet" is a dashed crown. Shape changes with colour, so either is enough on its own. It's the same tree at every score: leaves turn and fall, limbs sag, and near 100 it blossoms. The small one is in the logo and the browser tab, on a tile tinted with its tone, and plain by each repo, which has no score of its own and so gets one fixed tree per state; don't add another beside the score. The large one is also the empty view, once Esc has closed everything.

The large tree is alive: it sways, and drops a leaf every few seconds that grows back. When the score falls its leaves let go one by one and gather on the ground; when it rises they bud again, and the limbs lift. Even a tenth of a point moves a few leaves. It's drawn on one canvas at 30 frames a second, only while it's on screen (`src/client/play-tree.ts`).

## Colour means urgency

Surfaces are neutral slate. Set `data-tone` on an element, then use `text-tone`, `bg-tone`, `tone-tint` and `tone-edge` inside it.

| Tone    | Means                                                                            |
| ------- | -------------------------------------------------------------------------------- |
| Crimson | Leaked secrets, critical alerts, failing checks. Also buttons that remove things |
| Amber   | Yours to fix: conflicts, changes requested, high alerts, 14+ days untouched      |
| Blue    | Waiting for your review; the selected row, focus, and what just changed          |
| Emerald | Clear to go: ready to merge, checks passing. The filled button is always this    |
| Violet  | Branch hygiene, and nothing else                                                 |
| Slate   | Can wait: drafts, lower alerts, bots, stars                                      |

## Rules

- **One item, one queue.** `src/lib/workbench.ts` files each item once. A count is always the number of rows you get by clicking it, whatever else is filtered.
- **Say what's left out.** "Action required" hides queues that can wait, so the end of the list says how many. An empty list is never shown as an all-clear when something couldn't be checked; an unchecked queue shows a dash, not 0.
- **The overall score is about everything** except unassigned issues, which are work to pick up and not a problem, whatever the filters, and snoozing doesn't move it. It sits small in the header of every page and large on Health, never both at once: the small one becomes the large one, and comes back when you scroll past it. Its line is grey, with each rise in emerald and each drop in crimson. On Health it is the only number set large. It waits until everything has been checked rather than look better than it is.
- **Checks are said on their own.** "CI: Passing" sits beside the review or merge state, never inside it, and its icon never contradicts its words. A ratio such as 3/4 only appears when every check was counted.
- **Colour is never alone.** Every tone comes with words or a labelled icon.
- **One filled button per item**, the way forward. Everything else is outlined.
- **An action has one definition** (`item-actions.tsx`), shared by the row, inspector, keyboard and palette. If others see it or it can't be undone, it asks first. If it fails, a toast says why and links to GitHub.
- **Mono is for identifiers**, not for labels or decoration.
- **Contrast:** text is at least 4.5:1 on every surface and tint it appears on, in both themes. Boxes you
  type in are outlined in `line-field`, at least 3:1 against what they sit on.
- **Focus:** a solid blue ring. For a list item it goes round the whole row; Tab goes to the row and its
  actions, and skips the small links in its details, which the inspector has too.
- **Reading and scanning are set differently.** Text you read (an item's description) is `body`, in `fg-body`; text you scan (names, times, counts) stays compact, in `fg-subtle`.
- **12px is the smallest text**, except the diff preview: at 11px more of each line fits the inspector.
- **Density:** two lines per row. As the list narrows, extra buttons go first, then the diff size, then the chips move under the title; the inspector always has everything.
- **Motion** answers an action: the sync animation, a row that just changed, panels sliding over, the score moving to Health and back, its digits rolling as it changes. Only the large health tree and the live dot move all the time; add no others. All off under reduced motion.
- GitHub label colours in row details are GitHub's data, not categories.
