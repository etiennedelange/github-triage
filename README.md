# GitHub Triage

One pane for everything on GitHub that's waiting on you: pull requests, issues and security alerts. It runs on your own computer with a token that can only read, or [on your own Cloudflare account](#deploying-to-cloudflare), where changes on GitHub show within a couple of seconds.

> **Shared as-is.** I built this for my own projects. There's no hosted version to sign up for: everyone runs their own copy, under the [license](#license). On a deployed copy, only the GitHub accounts you list can sign in (`ALLOWED_USER_IDS`), normally just your own. If you list more, each one's data is [kept apart](#who-sees-what).

![The workbench in dark mode: the inbox grouped by urgency on the left, and the selected pull request as a page beside it, with its buttons, description, diff and facts](docs/screenshots/dashboard-dark.png)

<details>
<summary>Light mode</summary>

![The same workbench in light mode](docs/screenshots/dashboard-light.png)

</details>

## What's on screen

**The inbox** is one list, most urgent first. Every item is in exactly one queue:

| Queue                      | What's in it                                                                                                                        | Needs action |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| **Emergency alerts**       | Leaked secrets and critical alerts                                                                                                  | yes          |
| **Needs review**           | Open PRs where your review is requested                                                                                             | yes          |
| **Your PRs to fix**        | Your PRs with failing checks, conflicts or requested changes                                                                        | yes          |
| **Ready to merge**         | Approved PRs with no failing or running checks and no conflicts: yours, and others' on your repos                                   | yes          |
| **Unassigned intake**      | Open issues on your repos with no assignee                                                                                          | yes          |
| **Stale & branch hygiene** | Branches whose PR was merged or closed, and ones with no PR and no commits for 14+ days                                             | yes          |
| **Assigned issues**        | Open issues assigned to you                                                                                                         |              |
| **Security alerts**        | High, medium and low alerts, and any with no severity                                                                               |              |
| **Your open PRs**          | The rest of your open PRs: nothing for you to do yet, drafts last                                                                   |              |
| **Incoming & bot PRs**     | Other people's PRs, and Dependabot's 25 latest, that aren't ready to merge. Bots fold into one line, with **Safe updates** under it |              |
| **Starred activity**       | New stars, watchers and followers. Only here, never in the inbox                                                                    |              |
| **Snoozed & triaged**      | What you put aside. Shown in the rail only while it holds something                                                                 |              |

**Only what needs action**, under **Filter**, is on by default and leaves out the queues that can wait; a line under the list says how many items that is. Picking a queue always shows all of it. The repo, priority and search filters and **Hide bots** combine with it, live in the URL, and every count is the number of rows you get by clicking it.

**Workflows**, the button in the header, counts the GitHub Actions runs under way on your repos: running, queued, or held for an approval, which turns the count amber. It opens a list of them and of the last five that finished in the past hour; each opens on GitHub. The rail lists the same runs above the queues while something is under way or failed in the past hour, five until you choose **Show all**. A failure leaves the rail once the same workflow runs again on that branch or pull request. Under a run is the step it is on, such as **test › Integration tests 5/6**, or the one it failed at; click it for all its jobs, with their steps and how long each took. An action goes by its own name there, without its owner and version; point at it for the full one. Click a heading to fold its list to a count; that is remembered, and works for the inbox's groups, the queues and the repos too. Runs are not in the inbox and don't count towards your health.

**The inspector** is the selected item as a page: its description with its Markdown, a PR's checks and the start of its diff, an alert's affected version and fix, a branch's PR. Its buttons, the shortcuts and the command palette all run the same actions; the ones you need less are under **More**. The first button in the header shows the queues and repos beside the list, or hides them; a very wide window starts with them. Drag the lines between the panes to change their widths, which are remembered; double-click one to reset it. With the keyboard, `Tab` to a line and use the arrow keys, or `Enter` to reset. Below 1024px the page slides over the list.

The logo is a tree that shows your overall health: full and green when little is open, amber and thinning when things need work, red and nearly bare when a lot needs care, and a dashed outline until everything has been checked. The browser tab's icon follows it, and Health shows it large, as it was at any change you pick. The small tree by a repo says how that one is doing, in words when you hover: red for a failing default branch, critical alerts or failing checks on your PRs, amber for high alerts, conflicts or requested changes, green when its alerts were checked and nothing was found, a dashed outline when they weren't. Your own repos are listed without your username; with more than six repos, **Show all** opens the rest and a box that filters them by name. Queues with nothing in them fold away under the others; one that a filter empties stays, so the list doesn't move.

| Key                  | What it does                                                           |
| -------------------- | ---------------------------------------------------------------------- |
| `j` / `k`, `↓` / `↑` | Next, previous item                                                    |
| `Enter`, `o`         | Open it on GitHub                                                      |
| `a`                  | Assign the issue to yourself                                           |
| `m`                  | Merge the pull request (asks first)                                    |
| `d`                  | Delete the branch (asks first)                                         |
| `i`                  | Show its details, on small screens                                     |
| `1`–`9`              | Jump to a group                                                        |
| `r`                  | Sync with GitHub                                                       |
| `/`, Cmd/Ctrl+K      | Command palette: act on the item, switch queue or repo, filter, search |
| `f`                  | Give the open item the full width, or show the list again              |
| `Esc`                | Close what you opened last, one at a time, until nothing is open       |
| `?`                  | All shortcuts, and what the colours mean                               |

## What it can change on GitHub

Approving, merging (one or all safe updates), requesting changes, commenting, archiving and deleting a branch, and dismissing an alert all ask first. If GitHub refuses, a message says which permission is missing and links to the item on GitHub. **Snooze** and **Triaged** are kept in the browser only: GitHub has nowhere to put them.

| Action                                     | GitHub App or fine-grained token (write)                        | Classic token       |
| ------------------------------------------ | --------------------------------------------------------------- | ------------------- |
| Approve, request changes                   | Pull requests                                                   | `repo`              |
| Merge                                      | Contents (and Workflows, if the PR changes `.github/workflows`) | `repo` (`workflow`) |
| Re-run failed checks (GitHub Actions only) | Actions                                                         | `repo`              |
| Assign, comment on an issue, Ask @claude   | Issues                                                          | `repo`              |
| Comment on a pull request                  | Issues or Pull requests                                         | `repo`              |
| Delete or archive a branch                 | Contents                                                        | `repo`              |
| Dismiss an alert                           | Dependabot alerts, Code scanning alerts, Secret scanning alerts | `security_events`   |

- Approve and merge are for the commit you were shown; if someone pushed since, GitHub refuses. A branch with new commits isn't deleted either.
- **Safe updates** squashes Dependabot's minor and patch updates that passed every check, after showing you the list. Major versions, updates of unknown size, updates that add a package with a known vulnerability (or that couldn't be checked for one), commits by anyone but Dependabot or your own workflows, and anything GitHub won't merge yet are left for you, with the reason. The Worker checks each one again right before merging it. It merges one update per repo at a time: the others there are put on top of it by Dependabot (a `@dependabot rebase` comment as you, or **Update branch** if a workflow committed to it), and you can merge them once their checks pass again. That needs write access to Pull requests as well. Without write access to Contents it only shows the list, with links to GitHub. Point at the answer under an update, or tap it, to see every rule and how it went. The rules are in `src/lib/updates.ts`.
- **Archive** keeps the branch's last commit as the tag `archive/<branch>`, then deletes the branch.
- **Revoke key** opens the provider's key page (or GitHub's alert): GitHub has no API to revoke someone else's key.
- All of these only need the permission if you use them. Without any, the app still works read-only.

## First visit

- **Landing page** (`/welcome`, and `/` while you're signed out): what the app does, with real screenshots and a small inbox to try. This is the link to give people.
- **Sign-in screen** (`/signin`): where a link into the app leads while you're signed out, and where you land after signing out or when signing in fails, with the reason.
- **Tour**: starts by itself the first time you open the inbox in a browser. It lights up five places on the real screen (four on small ones) and can be skipped at any step, also with `Esc`. Take it again from the menu under your picture, or with **Take the tour** in the command palette.

Who can sign in is set by `ALLOWED_USER_IDS`. Anyone else is told that their account doesn't have access yet.

## Running it

You need Node.js 22.19 or newer and pnpm.

```sh
git clone https://github.com/etiennedelange/github-triage.git
cd github-triage && pnpm install
pnpm start                         # builds it, then opens http://localhost:4733
```

It asks for a token and links to GitHub's form for a **read-only** one, with the permissions filled in. Choose which repos it may read, then paste it. Nothing in the app can change GitHub with it.

What a read-only token leaves out:

- **Buttons that write**, such as approving and commenting: GitHub refuses them. Open the item on GitHub instead.
- **Some check results on private repos.** GitHub doesn't show checks to fine-grained tokens there. The app then reads the Actions runs, and whether GitHub would merge the pull request cleanly. If neither settles it, it says **CI: Not visible** and doesn't list the pull request as ready to merge.
- **Other owners' private repos.** One token covers you or one organization.

`pnpm start --gh` leaves nothing out. It uses the [GitHub CLI](https://cli.github.com)'s sign-in, which can usually write to all your repos; the app only does so when you press a button for it.

- `pnpm start --demo` runs it on made-up data, with no GitHub account.
- `--gh --orgs acme,acme-labs` also covers the branches and alerts of organizations. `--help` lists the rest.
- The token is kept in memory, sent to GitHub only, and never reaches the browser. So it asks each time; to skip that, set `GH_TOKEN` or `GITHUB_TOKEN` (`--ask` asks anyway).
- Only your own computer can open it: it listens on `127.0.0.1`, and refuses other addresses and other websites. Other programs on your computer could still open it.
- In a container, add `--host 0.0.0.0` and publish the port to your own computer only, on the same number: `-p 127.0.0.1:4733:4733`. In a [Docker sandbox](https://docs.docker.com/sandboxes-cli/workflows/development/): `sbx ports <sandbox> --publish 4733:4733`. Anyone who can reach that port can use your GitHub token.
- It follows `HTTPS_PROXY` and `NO_PROXY`, and `NODE_EXTRA_CA_CERTS` for a proxy's certificate.
- The lists and your history are kept in `~/.local/share/github-triage` (`~/Library/Application Support/github-triage` on macOS, `%LOCALAPPDATA%\github-triage` on Windows), in a folder per GitHub account. Delete it to start over.
- It updates only while it runs and a tab is open, without webhooks: see [Realtime coverage](#realtime-coverage).
- To update, `git pull && pnpm install`, then start it again.

It's the same Worker and Hub as on Cloudflare, run by Cloudflare's open source runtime (`local/cli.mjs`). `pnpm pack:local` makes an npm package of it, which isn't published yet.

### For development

```sh
cp .dev.vars.example .dev.vars     # then set GITHUB_TOKEN, e.g. from `gh auth token`
pnpm install
pnpm dev                           # http://localhost:5173
```

To look around first, `pnpm demo` runs the same app on made-up data at http://127.0.0.1:5199, with no token. Every button works there and nothing reaches GitHub.

`pnpm dev` runs the real Worker and Durable Object locally (workerd, via `@cloudflare/vite-plugin`), so what you test is what deploys. Without a GitHub App configured, the app runs in **local mode**: it uses your token, skips sign-in, and refuses any host other than localhost. The token stays server-side. To host it, deploy to Cloudflare (below), which adds GitHub sign-in.

### Security alert coverage

Security alerts are fetched per repo (3 calls each, up to `TRIAGE_MAX_REPOS`). When a scanner has no data for a repo, the note under **Security alerts** counts only the repos it ran on; if the token lacks permission (HTTP 403) or a scan failed, the inbox says so, so an empty list is never a false all-clear. The `gh` CLI's default token has no `security_events` scope; add it with `gh auth refresh -s security_events`.

The scan runs in the background in small batches, never inside a page request: see [Security scans](#security-scans) below.

### Stars and followers

**Starred activity** lists the latest stars and new watchers on repos you own and your newest followers, from one GraphQL request. Stars carry GitHub's timestamp and arrive live through the Star webhook. GitHub won't list a repo's stargazers to the App's sign-in token, so on the deployed app the Hub records stars from those webhooks instead, and only stars from after it started recording are shown. GitHub has no follow webhook and doesn't document follow times, so while a tab is open the Hub checks followers about every six minutes, and tells the tabs when there's a new one. Their follow time is read from GitHub's follower cursor, which happens to encode it; if that ever stops working, a follower is dated from when the dashboard first saw them. Watchers have neither a webhook nor any date, so they're always dated from when the dashboard first saw them; people already watching when tracking started aren't listed.

### Stale branches

**Stale & branch hygiene** checks up to `TRIAGE_MAX_REPOS` of your most recently pushed repos (you plus `TRIAGE_OWNERS`) five repos per GraphQL request, reading up to 100 branches each. The default branch and any branch with an open PR are skipped. A branch is listed as _Merged_ or _PR closed_ when its latest PR is done and nothing was pushed to it afterwards, so it's safe to delete, and as _No PR_ when it never had one and its last commit is 14+ days old. A branch pushed to after its PR closed counts as having no PR. The list is kept for 15 minutes; Sync, and Push or closed Pull request webhooks, refetch it. The old list stays up while a new one loads, or if GitHub fails.

### Overall score

One number from 0 to 100 for everything you triage except unassigned issues. You see it as the tree in the header and as the colour of the whole app, which drifts from a trace of green through amber to a warm red. Hover the tree for the number, or click it for the **Health** page (`/health`): the score over the last 30 days, what caused each rise and drop, and what would lift it most.

Each open item has a weight (`src/lib/score.ts`). A critical alert or a failing default branch weighs 35, a high alert or one of your PRs with failing checks 8, down to 1 for a bot PR or an issue assigned to you and 0.5 for a leftover branch. The score is `100 × 100 / (100 + total weight)`, so a total of 100 halves it, and fixing something always helps. It is shown to a tenth, so one merged PR still shows when a lot is open (below about 30 it takes a few). Unassigned issues, your own fresh PRs and drafts cost nothing, and snoozing doesn't change the score.

It uses no GitHub requests: the browser works it out from the lists it already has, so it moves with live updates. The Hub only stores what it was, when it changes, and what changed: how many more or fewer of each kind of problem, and the repo if it was all in one. It keeps every change for a week, then one a day for 90 days. Changes from before causes were stored say "Cause not recorded". Changes are recorded while a tab is open, once they've lasted five seconds, and show in every open tab. Until the PRs, alerts and branches have all been checked, it shows the last recorded score. Default branch checks are pushed too, so a fix on `main` counts as soon as its checks finish.

### What changed

A page (`/changes`) that sums up the last day, week or month across your repos when you press **Summarize**, so you don't have to go over everything yourself. Per repo, from GitHub's API:

- what was merged or pushed to the default branch, with security fixes picked out
- CI failures, the job and step that failed, and the next run that passed: the same commit run again, or the commit it passed with. That commit is where it passed, not proof that it was the cause
- Dependabot alerts opened, fixed or dismissed

**Could be unsafe** lists what fixed rules (`src/lib/recap.ts`) find in the diff: secrets, workflows that trust outsiders, actions that aren't pinned, new packages and install scripts, switched-off certificate checks, deleted or skipped tests, and commits that are unsigned, failing or have no pull request. The rules match text, so they miss things and sometimes flag what is fine. What couldn't be read is listed under each repo.

With [Claude's review](#claudes-review-optional) set up, an agent also reads each repo's diff, says what really changed and adds what it finds unsafe. It can't remove what the rules flagged.

### Fix with Claude

Issues have an **Ask @claude** button, in the inspector and on the row when you hover or focus it. It opens a comment starting with `@claude` that you can edit, and posts it on the issue. The [Claude GitHub Action](https://github.com/anthropics/claude-code-action) then picks it up and works on a fix. When the popover opens, the Hub checks that repo's `.github/workflows` for the Action. If it's missing, the popover says so and won't post, because nothing would answer. Set the Action up by running `/install-github-app` in Claude Code in that repo.

After you post, the row shows how far the run has got: _Asked Claude_, then _Claude working_ when `claude[bot]` comments, then _Branch ready_ when it pushes `claude/issue-<n>-…`, which links to the compare view to open the PR. If a PR is opened from that branch, the row shows _PR opened_. On a PR, a plain comment from Claude, such as an automatic review's, shows as _Claude replied_; only the Action's progress comment counts as _Claude working_. Progress arrives through the Issue comment, Push and Pull request webhooks. While Claude is still picking the run up or working and a tab is open, the Hub also checks GitHub directly every 30 seconds for Claude's comment, the branch and a PR from it, so runs advance in local mode (no webhooks) and after a missed delivery. It stops checking once a run reaches a PR or is a day old.

It needs write access to issues (see [What it can change on GitHub](#what-it-can-change-on-github)). Without it, GitHub's 403 is shown in the popover.

### Desktop notifications

Turn on **Notifications** at the bottom of the rail and allow them when the browser asks. A test notification confirms they work. From then on the Hub sends a Web Push for:

- a review requested from you or one of your teams
- an issue or PR assigned to you
- a PR or issue opened on your repos by someone else (not bots; Dependabot's PRs come with their own alert)
- an approval or a change request on your PR
- a comment that @-mentions you, or any comment on an issue or PR you opened (not from bots)
- a new security alert
- a Fix with Claude run that pushes its branch or opens its PR

They come from webhooks, so they need the deployed app (local mode gets no webhooks). They also arrive with every tab of the app closed, as long as the browser is running. If the browser is closed, the push service holds them for a day and delivers them when it next starts. A focused tab of the app gets no notifications; it has the live list. Clicking one opens the item on GitHub. The Hub makes its own VAPID key pair on first use, so there's nothing to configure. Signing out forgets this browser's subscription until you next load the app signed in.

### Caching

The Hub Durable Object is the only cache. It keeps the PR/issue inbox (one GraphQL request per list, one for Dependabot's PRs and one for your repos and their open counts, sent together) for about a minute, the last security scan for 15 minutes, stars & followers for five minutes, and stale branches for 15. **Sync** refetches the inbox, stars & followers, workflow runs and stale branches, though of the branches only repos pushed to since (all of them once an hour); a push rereads its own repo once, for all tabs. Webhook events about a PR or issue also expire the inbox, so the next page load is fresh. A tab that asks while another's answer is on its way gets that one. If GitHub fails (it drops queries that take about 10 seconds with a 502), a request is retried once; after that you see the last good inbox, with a warning icon in the header that says how old it is, and the page keeps trying. The stale-branch list works the same way. When GitHub's hourly GraphQL quota is spent, the Hub asks nothing more until it resets, or until GitHub's free quota check says there's some left, and the warning says when the reset is. Opening the dashboard shows the stored inbox at once, however old, while a new one loads; the header says "Updating" until it's in. The Worker logs how long each GraphQL query took, by name, with the quota left, and GitHub's message when one fails. In the browser, TanStack Query shares each response across components.

## Deploying to Cloudflare

Deployed, the app is one Cloudflare Worker. You sign in with GitHub, and changes on GitHub are pushed to open tabs as they happen.

### How it fits together

The browser app is a static Vite + React SPA. The Worker (`src/worker/index.ts`, Hono) never renders HTML; it handles:

| Path                                                                                                                                                      | What it does                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `/auth/login`, `/auth/callback`, `/auth/logout`                                                                                                           | GitHub App OAuth. Only users in `ALLOWED_USER_IDS` get a session (a signed, HttpOnly cookie). Tokens never reach the browser. |
| `/api/github/webhook`                                                                                                                                     | GitHub App webhooks, verified with `X-Hub-Signature-256`. Needs no session.                                                   |
| `/api/inbox`, `/api/security`, `/api/branches`, `/api/workflows`, `/api/workflows/jobs`, `/api/recap`, `/api/rate-limits`, `/api/refresh`, `/api/session` | JSON for the app, each a single call to the Hub. Typed end to end with Hono RPC (`src/client/api.ts`).                        |
| `/api/pr`, `/api/issue`, `/api/alert`, `/api/assignees`                                                                                                   | What the inspector shows about one item, read when you select it.                                                             |
| `/api/action`                                                                                                                                             | The only path that changes anything on GitHub. Same-origin POSTs only, each checked against the list in `src/lib/actions.ts`. |
| `/api/live`                                                                                                                                               | The dashboard's WebSocket.                                                                                                    |
| `/welcome`, `/signin`, `/assets/*`                                                                                                                        | The landing page, the sign-in screen and the built scripts, styles and pictures. Public: they hold no data.                   |
| everything else                                                                                                                                           | The app's page, behind the session check. Signed out, `/` shows the landing page and anything else goes to `/signin`.         |

The **Hub** Durable Object (`src/edge/hub.ts`), one per signed-in user, holds your OAuth tokens and refreshes them. Refresh tokens are single-use, so there's exactly one place that refreshes. It also holds the open tabs' WebSockets, which hibernate so idle tabs cost nothing, and it turns changes into small updates:

- A webhook is reduced to the one PR or issue it's about (`src/edge/events.ts`). A 1.5s debounce collapses bursts, such as 20 check suites finishing, into **one** GraphQL request for just those items. Each item is then filed into lists with the same rules as the inbox searches (`sectionsFor` in `src/lib/triage.ts`), and only that item is pushed.
- A security alert webhook only says which alert changed. The Hub reads it with your own token, as not everyone who can read a repo may see its alerts.
- What's too much to send, such as the stale branches, the Hub rereads itself, once, and then tells the tabs to fetch it from the Hub.
- With no tab open, the Hub only checks that the repo is one you can read (at most once a minute) and notes that something changed; the next tab to open resyncs once.

Each tab has one WebSocket, which every page and panel shares. While it's up nothing in the browser polls, except for the steps of a workflow run you're looking at: request budgets, new builds and score changes come over it as well. If it drops, the timers take over until it's back.

The browser overlays these updates on the snapshot it fetched. A change is shown as an edit: the old word is struck out beside the new one, with a `~` in the margin; something new gets a dot, and what is done is struck out and folds away. The marks stay until you open the item, or for a few seconds if you already have it open. If you were in another tab, what you missed plays when you come back; if it is further down the list, a round button takes you there. Comments and labels just update, and what you did yourself is never marked. If a tab could have missed something (it was offline, or it was rendered from an older cached snapshot), it runs **Sync** once. While the connection is up there is no Sync button, as there is nothing to fetch: `r` and the command palette still do it, and the button comes back when the connection is down.

### Who sees what

Nobody sees anything of another user's, and only sees what GitHub shows them:

- **Who gets in:** only the user IDs in `ALLOWED_USER_IDS`. An ID never changes hands; a login can be given up and then taken by someone else. An empty list, or a login in it, lets nobody in. Taking someone off it ends their session at the next request.
- **Storage:** each user has a Hub of their own, named by their ID. The Worker picks it from the signed session cookie alone, so nothing in a request can name another's. A Hub refuses tokens that aren't its user's.
- **Reading:** every list, detail and alert is asked of GitHub with your own token.
- **Webhooks:** GitHub sends them for every repo the App is installed on, whoever installed it. Each Hub asks GitHub, as its own user, which repos they can read, and drops the rest before keeping or showing anything. If GitHub can't say, it's dropped too. That answer is used for a minute, so someone who loses access to a repo can hear of it for up to a minute more.
- **Browser:** answers from `/api` are never cached. If someone else signs in on the same browser, what you snoozed or triaged is removed, and a tab that was open reloads as them.

Two people with access to the same repo both see that repo, as on GitHub. Whoever runs the deployment controls its storage and secrets, so they could read all of it. If [Claude's review](#claudes-review-optional) is set up, everyone's summaries use the same Anthropic workspace.

`src/edge/isolation.test.ts` runs two users against the real Worker and Hub code and checks all of this except the browser part.

### Setup

1. **Create a GitHub App** (Settings → Developer settings → GitHub Apps → New):
   - Callback URL: `https://<your-host>/auth/callback`. Leave **Expire user authorization tokens** on.
   - Webhook URL: `https://<your-host>/api/github/webhook`, with a random secret.
   - Repository permissions: read access to Metadata, Pull requests, Issues, Checks, Commit statuses, Contents, Actions, Dependabot alerts, Code scanning alerts and Secret scanning alerts. Make it **Read and write** for the [actions you want to use](#what-it-can-change-on-github), Actions included if you want to re-run checks. If you change this on an existing App, GitHub asks you to accept the new permissions on each installation. Organization permission: Members (read), so team review requests count.
   - Subscribe to events: Pull request, Pull request review, Issues, Issue comment, Check suite, Workflow run, Push, Repository, Star, Dependabot alert, Code scanning alert, Secret scanning alert. Add Status if your CI uses commit statuses. Installation events are sent to every App anyway.
   - Generate a client secret, then **install** the App on your account and on any orgs in `TRIAGE_OWNERS`.
2. **Set the configuration.** In `wrangler.jsonc`, remove `routes`, or replace its `pattern` with a domain on your own Cloudflare account: it holds mine, so the deploy would fail. Without it your host is `github-triage.<your-subdomain>.workers.dev`. Put `ALLOWED_USER_IDS` (your numeric user ID, from `gh api user --jq .id`) and optionally `TRIAGE_OWNERS` in `vars`. Then add the secrets:
   ```sh
   pnpm wrangler secret put GITHUB_CLIENT_ID
   pnpm wrangler secret put GITHUB_CLIENT_SECRET
   pnpm wrangler secret put GITHUB_WEBHOOK_SECRET
   pnpm wrangler secret put SESSION_SECRET        # e.g. openssl rand -hex 32
   ```
3. `pnpm run deploy` (plain `pnpm deploy` is a pnpm built-in)
4. Optional, but What changed is much better with it: [set up Claude's review](#claudes-review-optional).

To try sign-in locally, fill in the OAuth section of `.dev.vars` with a second GitHub App whose callback is `http://localhost:5173/auth/callback`. After changing bindings in `wrangler.jsonc`, run `pnpm cf-typegen`.

**Previews.** Every branch's Cloudflare preview runs on the same made-up data as `pnpm demo`: `previews.vars` in `wrangler.jsonc` sets `MOCK_GITHUB`, so a preview needs no GitHub App or secrets, skips sign-in and never calls GitHub. Buttons work, and what you did resets an hour after your first change. Anyone with the link can open one: the app and its tour at `/`, the landing page at `/welcome`, the sign-in screen at `/signin`. Production never sets `MOCK_GITHUB`.

### Claude's review (optional)

A step of its own, easy to forget: the page shows a sparkle icon beside **Summarize** until it's done; hover or press it for the steps. Without it, [What changed](#what-changed) shows GitHub's facts and the fixed rules only, and nothing goes to Anthropic. With it, each **Summarize** starts one [Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview) session per changed repo, for at most 15 repos and at most $0.50 of usage each.

What to know first:

- **Diffs of your repos, private ones too, are sent to the Claude API.** Lockfiles, generated files and `.env` files are left out, and known kinds of secret are masked, but not every secret has a known shape. Anthropic keeps the sessions until you delete them.
- The agent has no shell, network or GitHub access. It can only hand in a review, so a diff that tries to instruct it can at most make that review wrong.
- The summaries are stored in your Hub, and deleted when you sign out.

1. Install the [`ant` CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart) (2.18 or later), sign in with `ant auth login`, and create the agent and its environment. The IDs are written to `claude-lock.json`; commit it.
   ```sh
   ant apply agents/recap-reviewer.md environments/recap.yaml
   ```
2. In the Claude Console, trust the Worker with [Workload Identity Federation](https://developers.cloudflare.com/workers/configuration/federated-credentials/anthropic/), so no key is stored: a rule for the issuer `https://oidc.cloudflare.com/accounts/<ACCOUNT_ID>/federated` and the subject `worker:<WORKER_ID>`, with the scope `workspace:developer`.
3. In `wrangler.jsonc`, add the IDs to `vars` and the binding at the top level, then deploy. Leave `previews` alone: previews use a made-up review.
   ```jsonc
   "vars": {
     "CLAUDE_AGENT_ID": "agent_…",
     "CLAUDE_ENVIRONMENT_ID": "env_…",
   },
   "federated_credentials": [
     {
       "binding": "CLAUDE",
       "provider": "anthropic",
       "organization_id": "…",
       "federation_rule_id": "fdrl_…",
       "workspace_id": "wrkspc_…",
     },
   ],
   ```

Instead of step 2 and the binding, you can store a key: `pnpm wrangler secret put ANTHROPIC_API_KEY`. For `pnpm dev`, put it in `.dev.vars` with the two IDs.

### What sign-in changes

- The OAuth token only sees **private** repos where the App is installed. Public repos are unaffected. A review request on someone else's private repo, where your App isn't installed, won't show up.
- Security scans cover the repos the App is installed on (capped by `TRIAGE_MAX_REPOS`), not the owners in `TRIAGE_OWNERS`.

### Security scans

A scan is 3 GitHub calls per repo, which can be well over Cloudflare Workers' per-invocation subrequest limit. So the Hub Durable Object owns scanning instead of any request: it runs a bounded batch of repo/scanner calls per alarm tick (`src/edge/hub.ts`), checkpointing progress in its own storage and resuming on the next tick until a full pass completes, then stores the result. The dashboard just reads whatever the Hub last finished. Alert webhooks keep the stored scan current. A page load kicks off a new one when it's missing or older than 15 minutes, and so does an open tab every hour (15 minutes in local mode, which has no webhooks). Open tabs are told when a scan finishes; while a scan is running (typically only ever on first deploy) the inbox says so instead of showing an error.

### Realtime coverage

| What                                                                                      | How it updates                                                                                                                         |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| PRs, issues, checks, branches, stars and alerts on repos with the App installed           | Webhooks, typically within about 2s                                                                                                    |
| Default branch checks, and so Health                                                      | Webhooks, when the checks finish                                                                                                       |
| Checks on PRs from forks, commit statuses (the older API that some CI services still use) | Webhooks; statuses need the App subscribed to Status events                                                                            |
| Health's score, line and causes                                                           | Worked out in the browser as the rest changes; each change is pushed to the other tabs                                                 |
| Other repos (e.g. a review request on a public repo)                                      | A search for PRs and issues involving you that changed since the last check, every 2 minutes                                           |
| Workflow runs                                                                             | Webhooks. Every 15 minutes, and every 2 in local mode, also read from the 15 repos pushed to last                                      |
| The step a workflow run is on                                                             | About every 10 seconds, longer with more than five running, while one runs and a visible tab lists it. GitHub has no webhook for steps |
| Followers and watchers                                                                    | About every 6 minutes                                                                                                                  |
| Request budgets, a new version of the app                                                 | Every 2 minutes                                                                                                                        |
| Anything a lost webhook, or local mode without them, would miss                           | The Hub rereads the lists and stale branches every 15 minutes                                                                          |

The timed ones run in the Hub, once for all tabs, and only while one is open. Steps are the exception: the tab asks, and the Hub reads them from GitHub once for all tabs.

## Development

Open the repository in its dev container (VS Code: **Dev Containers: Clone Repository in Container Volume**). The container provides Node.js 24, pnpm via Corepack, the GitHub CLI and Claude Code. Claude's configuration lives in a per-container volume, so run `claude` once to sign in and `gh auth login` to authenticate the GitHub CLI.

```sh
pnpm check       # format, lint and type-check (Vite+: Oxfmt, Oxlint)
pnpm test        # Vitest: triage rules, alert normalization, auth, webhooks
pnpm build
pnpm format      # apply formatting
pnpm demo        # the app on fictional data
pnpm screenshots # regenerate docs/screenshots from fictional data
```

`pnpm demo` runs the real app against a fake GitHub (`src/mock/`) with made-up users, repos and alerts, which remembers what you do until you stop it. `pnpm screenshots` does the same and saves light and dark screenshots with Playwright. Both use their own Worker config and throwaway state, so they never read your `.dev.vars` or touch your account. If Chromium is missing, run `pnpm exec playwright install chromium`.

Stack: Vite + React 19 SPA, Hono on Cloudflare Workers, a Durable Object as the store (tokens, cache, live updates), TanStack Query, TypeScript, Tailwind CSS 4, shadcn/ui (radix-vega), Zod at the GitHub API boundary, Lucide, next-themes (a plain React library, despite the name).

`GITHUB_API_URL` points the app at a different API root (GraphQL at `${GITHUB_API_URL}/graphql`), which is handy for testing against a mock server.

Layout: `src/client/` is the browser entry (API client, URL state). `src/worker/index.ts` is the Worker. `src/edge/` is the Cloudflare side: auth, webhooks, the Hub Durable Object and the live protocol. `src/lib/github/` does the GitHub calls (inbox, security, the inspector's details, and the writes in `actions.ts`). `src/lib/triage.ts` holds the pure rules and schemas, and `src/lib/workbench.ts` what goes in which queue and every count. `src/components/triage/` is the UI.

## Sponsor

It's free. If it helps you, you can [sponsor me on GitHub](https://github.com/sponsors/etiennedelange).

## License

Copyright © 2026 Etienne de Lange. Licensed under the [GNU AGPL, version 3](LICENSE).

You can use, change, share and host it, also for money. If you share it, or let others use a changed copy over a network, you have to offer them that copy's full source code under the same license, and keep the copyright notices. Put the address of your code in `src/lib/site.ts`: the app links to it. The license doesn't cover using this project's name or logo as your own.
