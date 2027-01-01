---
type: Todo
title: To do
description: Work that is wanted but still needs a decision, with what is known so far and when it counts as done.
tags: [todo, publishing, merging, permissions]
---

# Publish the local version, so one command starts it

- **Status:** open; waits for a name
- **Noted:** 2027-01-01

`pnpm pack:local` already makes the package, and `npx` runs it. Before publishing:

- Choose a name without "GitHub" in front, and check that it's free on npm.
- Look at `npm audit` on the package. `miniflare` pins a `ws` with known denial-of-service problems (D-008), and our override doesn't reach people who install it. Wait for a release without it, if there is one by then.
- Publish from a workflow with npm's trusted publishing, so no token is stored.
- Replace the three commands on the landing page and in the README with the one.

# Allow merging from the app, safely

- **Status:** open; the owner still has to decide how
- **Noted:** 2027-01-01

## Where it stands

The code can merge a pull request (`m`), approve and merge, merge all safe updates, and delete or archive a branch. On the live site GitHub refuses all of these, because the GitHub App has read-only access to Contents ([D-011](decisions.md)). In the local version they only work with a token that can write, such as the GitHub CLI's (`--gh`), and not with the recommended read-only one. The buttons still show on the live site and with a read-only token: whether **Merge** is offered depends on your own role in the repo, not on what the App may do. Safe updates does notice, and only lists the updates with links to GitHub.

The landing page and the tour don't mention merging, so they promise nothing that fails.

## Why it isn't simply switched on

Write access to Contents is standing access to change code in every repository the App is installed on. A break-in, a bad package or a bug here could then push code anywhere, and with other users, into their repositories too. Merging can also deploy.

## Options to weigh

None of these is chosen, and what GitHub allows has to be checked for each first.

| Option                                                                | For                                                      | Against                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Link to GitHub instead of a Merge button                              | No new access at all                                     | One more step, and no merging of several updates at once                                          |
| A second GitHub App with write access, installed only on chosen repos | Opt-in per repo; the main App stays read-only            | The server still holds a token that can change code in those repos; a second App to set up        |
| A workflow in each repo that merges when the app asks                 | The write token stays in that repo and ends with the job | Set-up per repo, and the App needs write access to Actions, so the workflow must check for itself |
| Write access to Contents for the main App                             | Works with the code as it is                             | The full risk above, for every repo and every user                                                |

## Questions to answer

- Is merging from here worth it, now that routine updates can merge themselves (D-006, D-011)?
- Should it be asked for per repo, per user, or both, and how does someone turn it off?
- Should it need a fresh sign-in or confirmation, so that a stolen session can't merge?
- Does branch protection have to be on for a repo before the app may merge there?
- Do deleting and archiving branches, which need the same access, follow the same answer?

## Done when

- The choice is in the [decision log](decisions.md), and updates D-009 and D-011.
- Merge, approve and merge, and the branch buttons only show where they will work.
- Tests show that a merge can't reach a repo that hasn't allowed it, or another user's.
- The README's permissions table, the landing page and the tour say what is then true.
