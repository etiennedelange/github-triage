---
name: github-triage
description: What needs you across your GitHub repos, most urgent first.
colors:
  light:
    { ground: "#ffffff", raised: "#f4f4f7", highlight: "#e8e8ee", line: "#dadae2", fg: "#08080c", fg-subtle: "#585868", violet: "#5230e0" }
  dark:
    { ground: "#000000", raised: "#131318", highlight: "#22222b", line: "#2c2c37", fg: "#f5f5f8", fg-subtle: "#a3a3b3", violet: "#a194ff" }
  urgency: { danger: "#ff625a", orange: "#ff9d42", warning: "#ffd23f", success: "#45d98a", ink: "#000000" }
typography:
  family: "Archivo (variable width and weight)"
  headline: { size: "30px", weight: 700, width: "116%" }
  group: { size: "18px", weight: 700, width: "116%" }
  row: { size: "14px", weight: 500, width: "96%" }
  detail: { size: "12px", weight: 400, width: "88%" }
radius: "5px"
---

# Design system: GitHub Triage

This app's own look. It doesn't follow the personal brand; `src/styles/theme.css` holds every colour and font.

## Choices

- **Hue means urgency.** The grounds are plain white and plain black, and the greys barely tinted, so red, orange, yellow and green are the only loud things on the page. The exception is violet: links that act, focus, and rows that just changed.
- **The strip is the one bold thing.** What needs you runs across the page, each part in its urgency's colour and wider the more there is. Every row it counts has the same colour on its edge. Everything else stays quiet.
- **One typeface, by width.** Archivo runs wide for the headline, groups and big numbers, and narrow for rows and details, which is what lets a row hold so much. Monospace is only for commands.
- **Space, not lines.** No boxes and no rules between lists: headings and even spacing separate them.

## Creative North Star

A to-do list for your GitHub work: it says how many things need you and what to do about each, and everything else waits its turn quietly. It refuses to be a feed, and it never shows an empty list as an all-clear when it couldn't check.

## Project-specific rules

- **Grouped by what you do, not by what GitHub calls it.** The groups are verbs (Secure, Fix, Review, Merge, Work on). Anything that isn't your next step goes under Can wait, with lighter titles.
- **Reasons are words.** Every row says why it's there ("Checks are failing") in the status colour, with no pill. Only Claude's status is a pill, as it's also a link.
- **No cards, no grid of empty cells.** The filled surface is for hover and dialogs.
- **Filled means needs you.** In the repo line a filled count is what needs you and a plain one what can wait, so the two differ without colour.
- **Health is a dot with words.** A repo's dot is never the only sign: its label, and By repo, say what's wrong. Hollow means not checked, so green is never a guess.
- **The selected scope is the heading.** With a repo picked, its name takes the headline's place, with the way back to all repos in front of it. A picked filter is filled.
- **Urgency has four steps.** Danger, orange for "next in line" (changes requested, conflicts, high alerts, 14+ days untouched), yellow for reviews and work in progress, green for clear to go. Grey for the rest.
- **Text has its own shades.** The strip's colours always carry black text. Status words use `--danger-text`, `--orange-text`, `--warning-text` and `--success-text`, each at least 4.5:1 on the ground, raised and highlight surfaces.
- **Pills are outlined, not tinted.** Coloured text on a tint of itself loses contrast.
- **Violet is news and action, never status.**
- **Theme switching** goes through next-themes with `data-theme` (light or dark); the `dark:` variant targets `[data-theme="dark"]`.
- **Density:** one line per item, 14px titles, 12px details, rows 30px tall. Reason, repo and age line up on the right; details that don't fit are left out whole, never cut. Two even columns from 1024px, so no side is left half empty. On phones a row takes two lines. The one motion moment is the refresh animation, off under reduced motion.
- GitHub label colours in row meta are GitHub's data, not categories.
