---
name: github-triage
description: What needs you across your GitHub repos, most urgent first.
colors:
  light:
    { ground: "#f7f7f6", panel: "#ffffff", highlight: "#e6e6e5", line: "#dededc", fg: "#11161d", fg-body: "#3b4553", fg-subtle: "#535e6e" }
  dark:
    { ground: "#101114", panel: "#08090b", highlight: "#1f2022", line: "#28292c", fg: "#e9edf3", fg-body: "#b9c2cf", fg-subtle: "#98a3b3" }
  tones-light: { crimson: "#b91c28", amber: "#855000", blue: "#0b5cc4", emerald: "#0d6b3a", violet: "#6438c4", slate: "#535e6e" }
  tones-dark: { crimson: "#ff7b75", amber: "#eaa94a", blue: "#6bb0ff", emerald: "#4ec583", violet: "#b99bff", slate: "#98a3b3" }
  pink: { light: "#cc1f6d", on-light: "#ffffff", dark: "#ff5fa8", on-dark: "#14060d" }
typography:
  sans: "IBM Plex Sans: everything you read"
  mono: "IBM Plex Mono: item numbers, paths, branches, diffs, quotas, keys"
  title: { size: "28px", weight: 600, tracking: "-0.015em" }
  heading: { size: "15px", weight: 600 }
  row: { size: "15px", weight: 400 }
  body: { size: "17px", weight: 400, line: "1.7", color: "fg-body" }
  detail: { size: "13px", weight: 400 }
  diff: { size: "13px", weight: 400 }
radius: "5px"
---

# Design system: GitHub Triage

This app's own look. It doesn't follow the personal brand; `src/styles/theme.css` holds every colour and font.

## North star

An inbox you empty from the top, and one page for how it is going (Health). A list, and the page it opens: the item you're on is what you read, so it gets the room. Queues and repos dock beside the list on a very wide screen, or when you ask, and an item can take the list's room too (`f`). Dark is the default; light is a full second theme, not an inversion.

## The look: a page and its index

A docs site shows thirty lines without strain because every line is set alike. So does this.

- **One weight, one left edge.** Rows are regular weight and share an edge with their heading. Only headings are bold. A hairline and some space part the groups; rows have neither lines nor boxes, and enough of a gap that two highlights never touch.
- **Urgency is said once.** A group's count carries its tone; in the rail only the emergencies do. In a row, only what is wrong is coloured (red or amber): "Approved", "Claude replied" and a diff's size are grey.
- **The page has a head, a text and facts.** The head is where it's from, its title and its buttons, on the page itself: no box, no tint, no coloured edge. Facts (state, checks, author, size, labels) stand in a column beside the text, named; in a narrow pane they run in a line above it.
- **States are words, not pills.** Boxes are for things you can press.
- **Details never break mid-word.** A row's detail line drops what doesn't fit; your own repos go by name alone, and on others the owner is cut before the name. The demo data has short and long names to test this.
- **Space separates details**, not dots. Labels are in sentence case.
- **IBM Plex**, Sans and Mono: one sober family drawn for technical work, so paths and hashes sit naturally beside the text.

## The tree

Health is a tree, and it's the logo. `src/lib/tree.ts` grows it from the score at two sizes: with every leaf on Health, and with only its main limbs and a few big leaves everywhere else, so it reads at 16 px. "Not checked yet" is a dashed crown. Shape changes with colour, so either is enough on its own. It's the same tree at every score: leaves turn and fall, limbs sag, and near 100 it blossoms. The small one is in the logo and the browser tab, on a tile tinted with its tone, and plain by each repo, which has no score of its own and so gets one fixed tree per state; don't add another beside the score. The large one is also the empty view, once Esc has closed everything.

The large tree is alive: it sways, and drops a leaf every few seconds that grows back. When the score falls its leaves let go one by one and gather on the ground; when it rises they bud again, and the limbs lift. Even a tenth of a point moves a few leaves. It's drawn on one canvas at 30 frames a second, only while it's on screen (`src/client/play-tree.ts`).

## Colour means urgency

Surfaces and lines are plain neutrals, before the mood (below): the page is the extreme (white, near-black), the list one step in from it. Set `data-tone` on an element, then use `text-tone`, `bg-tone`, `tone-tint` and `tone-edge` inside it.

| Tone    | Means                                                                            |
| ------- | -------------------------------------------------------------------------------- |
| Crimson | Leaked secrets, critical alerts, failing checks. Also buttons that remove things |
| Amber   | Yours to fix: conflicts, changes requested, high alerts, 14+ days untouched      |
| Blue    | Waiting for your review; focus                                                   |
| Emerald | Clear to go: ready to merge, checks passing                                      |
| Violet  | Branch hygiene, and nothing else                                                 |
| Slate   | Can wait: drafts, lower alerts, bots, stars                                      |

**Pink is the app's own**, and the one hue that isn't a tone. It is on the filled button and, as a wash, the row you're on and the header's Update: where you are and the way forward. Nowhere else, or it stops standing out. The logo keeps the colour of your health.

## Rules

- **One item, one queue.** `src/lib/workbench.ts` files each item once. A count is always the number of rows you get by clicking it, whatever else is filtered.
- **Say what's left out.** "Only what needs action" hides queues that can wait, so the end of the list says how many. An empty list is never shown as an all-clear when something couldn't be checked; an unchecked queue shows a dash, not 0.
- **The overall score is about everything** except unassigned issues, which are work to pick up and not a problem, whatever the filters, and snoozing doesn't move it. The header says it with the tree alone. Health says it in a word first ("Needs care"), then the number in a sentence, then one grey line with a dot on the change you're at: no number is set large, and the list says which way each change went. The line has a fixed number of places to turn, so a busy hour can't knot it. It waits until everything has been checked rather than look better than it is.
- **Checks are said on their own.** "CI: Failing" sits beside the review or merge state, never inside it, and its icon never contradicts its words. A ratio such as 3/4 only appears when every check was counted.
- **The mood is a trace.** Page, panels and highlights take on 4 to 6% of the score's colour, between the three tones, so you feel the state on every page. Never text, lines, buttons or states: red there means "this one needs you", and it has to stand out from a red mood.
- **A change is an edit (Redline).** The old word is struck out beside the new one, with a mark in the margin in the item's tone: `~` changed, a dot for new. It stays until you've seen the item, so nothing is missed by looking away, and it's the only effect for news. Only what changes what you'd do counts; the rest updates quietly.
- **Colour is never alone.** Every tone comes with words or a labelled icon.
- **One filled button per item**, the way forward. One more action stands beside it, then Snooze; the rest fold under "More". On Health actions are plain text.
- **An action has one definition** (`item-actions.tsx`), shared by the inspector, keyboard, palette and Health. If others see it or it can't be undone, it asks first. If it fails, a toast says why and links to GitHub.
- **Mono is for code**: numbers, paths, branches, diffs. Repo names are read as words, so they are Sans.
- **Contrast:** text is at least 4.5:1 on every surface and tint it appears on, in both themes. Boxes you
  write in are outlined in `line-field`, at least 3:1 against what they sit on. The two searches, in the header and over the repos,
  have a soft fill and an icon instead.
- **Focus:** a solid blue ring. For a list item it goes round the whole row; Tab goes to the row
  and skips the small links in its details, which the inspector has too.
- **Reading and scanning are set differently.** A description is `body`, in `fg-body`, at most 70 characters wide, whole, with its Markdown: headings, lists and code. Raw HTML in it is dropped and images are links. Text you scan stays compact, in `fg-subtle`.
- **12px is the smallest text**, and only for footnotes and keys.
- **A row says only what helps you pick it:** title, repo, age, and its state if something is off. Labels, passing checks and who commented last are in the inspector; diff size shows only where you're asked to review.
- **Rows have no buttons.** What you can do is on the page beside them, and on the keys. Repeated on every row, buttons are the loudest thing on screen.
- **A card is for what could hurt.** On What changed each risky find gets one, with why it matters; what only needs a check gets a line. Cards for both would make everything look equally urgent.
- **Workflow runs are news, not work.** They have a button in the header and a list in the rail, never a queue or a weight in the score. Running, queued and passed are grey; only "Needs approval" and "Failed" are coloured. The header's button never moves or goes, only its number does.
- **Normal says nothing.** The header names the connection only when it's down.
- **Say it once.** A queue on its own page has no second heading, empty queues fold away in the rail (a filter never folds one, so picking a repo moves nothing), the repo list folds after six, filters sit behind one button, and the API quotas are in the account menu until they run low.
- **A heading folds its list**, with one control (`fold.tsx`): a chevron after the words, a quick close (0.18s), and what's wrong still said when it's shut. Your folds in the inbox and rail are remembered; a search or a queue on its own page ignores them, and going to an item unfolds its group. A list that stops short always has a "Show all".
- **The lines between panes move.** Drag one to share out the room, or use the arrow keys on it; a double click puts it back. It only shows itself under the pointer, and the open item always keeps enough to be read in.
- **Motion** answers an action: a row that just changed, panels sliding over, the score's digits rolling and the mood fading as it changes. A state never snaps: its colour, mark and words fade in and out over about 0.4s. Only the large health tree moves all the time; add no others. Work you wait for may move until it is done, if what moves is what is being worked on: on What changed, data runs into a chip from the repos being read. That chip has no box round it. All off under reduced motion.
- GitHub label colours in row details are GitHub's data, not categories.

## Landing page, sign-in and tour

They use the app's own type, colours and tree, so someone who signs in arrives somewhere they know.

- **The product is the picture.** The hero is a working inbox: clear an item and the tree and the page's tint answer, with the app's own weights. Every other picture is a real screenshot on the demo data, in the reader's theme, and a phone's own on a phone. No invented customers, numbers or quotes.
- **One filled button** in view, as in the app: signing in.
- **Headlines** go up to 72px here, in Plex Sans at 600, and say what you get in a few words.
- **The tour points at the real screen**, never at a picture of it. One pink ring, one card, five stops at most, and a way out at each. What isn't on screen has no stop. The page behind is inert, so nothing on it can be pressed by mistake. Advancing is always the same button.
