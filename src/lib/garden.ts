// The garden: the same data as the panels, drawn as beds (repos) and plants (pull requests,
// issues, alerts…). Pure, so the browser and the tests share it. The drawings are in
// src/sketch/plants.ts; this decides what grows where. See docs/plans/2026-12-18-triage-garden.md.

import { isActiveRun, type ClaudeRuns } from "@/lib/claude";
import type { ActivityEvent } from "@/lib/github/activity";
import type { StaleBranch } from "@/lib/github/branches";
import { isStale, prNextStep, type Issue, type PullRequest, type SecurityAlert } from "@/lib/triage";
import { seedOf, type PlantKind } from "@/sketch/plants";

/**
 * What's waiting on you, most urgent first: the order of the "Waiting on you" line, which uses it
 * too. Everything else in the garden is calm and comes after.
 */
export const URGENCY = ["critical", "failing", "reviews", "changes", "conflicts", "high", "assigned", "merge"] as const;
export type Urgency = (typeof URGENCY)[number];

/** How a plant is coloured: red only for danger, orange when it needs you, pencil otherwise. */
export type Tone = "danger" | "needs" | "calm";

export type Plant = {
  /** Its URL, or a made-up key for plants that aren't one thing (a bed's stale branches). */
  id: string;
  kind: PlantKind;
  tone: Tone;
  /** Set for plants waiting on you; drives the order of "tend first". */
  urgency?: Urgency;
  repo: string;
  url: string;
  title: string;
  number?: number;
  /** One line under the title on the card, like a row's meta. */
  detail: string;
  /** What a screen reader hears: what it is and its state. */
  label: string;
  /** For the card: the newest comment, if any. */
  comment?: { author: string; excerpt: string };
  /** The issue, so the card can offer "ask @claude". */
  issue?: Issue;
  /** 0–1: how tall it grows (a PR's size). */
  size: number;
  seed: number;
  /** Untouched for 14+ days: drawn greyer. */
  stale: boolean;
  /** When it was planted: plants keep their place in a bed by this. */
  plantedAt: string;
};

export type Bed = {
  repo: string;
  /** Shown, in planting order. Urgent plants are always among them. */
  plants: Plant[];
  /** Plants that didn't fit: the seed packet. */
  more: number;
  /** How many of its plants need you. */
  waiting: number;
};

export type Garden = {
  beds: Bed[];
  /** Every plant waiting on you, most urgent first. */
  tend: Plant[];
  plants: number;
  /** Every plant in the garden, shown or not: what counts as having left it. */
  ids: Set<string>;
};

export type GardenInput = {
  review: PullRequest[];
  mine: PullRequest[];
  incoming: PullRequest[];
  assigned: Issue[];
  untriaged: Issue[];
  /** Undefined while the scan is pending or failed. */
  alerts?: SecurityAlert[];
  branches?: StaleBranch[];
  activity?: ActivityEvent[];
  runs?: ClaudeRuns;
  /** Draw only this repo's bed, large and uncapped. */
  repo?: string;
  now?: number;
};

/** A bed shows this many plants, the rest in a seed packet; a bed on its own (the repo filter) more. */
export const BED_CAP = 12;
export const BED_CAP_ALONE = 48;
/** Birds stay for a day. */
const VISIT_MS = 86_400_000;

const RANK = new Map<string, number>(URGENCY.map((u, i) => [u, i]));
const rankOf = (p: Plant) => (p.urgency ? RANK.get(p.urgency)! : URGENCY.length);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const repoName = (repo: string) => repo.split("/")[1] ?? repo;

/** A PR's size as a plant's height: logarithmic, so a 2,000-line PR is tall but not a tree. */
export const sizeOf = (pr: Pick<PullRequest, "additions" | "deletions">) => Math.min(1, Math.log10(1 + pr.additions + pr.deletions) / 3.3);

const isDependabot = (login: string) => /^dependabot(\[bot\])?$/i.test(login);

function itemPlant(
  item: PullRequest | Issue,
  kind: PlantKind,
  tone: Tone,
  urgency: Urgency | undefined,
  state: string,
  now: number,
): Plant {
  const what = item.kind === "pr" ? "Pull request" : "Issue";
  const stale = isStale(item.updatedAt, now);
  return {
    id: item.url,
    kind,
    tone,
    urgency,
    repo: item.repo,
    url: item.url,
    title: item.title,
    number: item.number,
    detail: state,
    label: `${what} ${item.number} in ${repoName(item.repo)}, ${state}${stale ? ", untouched for 14 days or more" : ""}: ${item.title}`,
    comment: item.latestComment && {
      author: item.latestComment.author,
      excerpt: item.latestComment.excerpt,
    },
    issue: item.kind === "issue" ? item : undefined,
    size: item.kind === "pr" ? sizeOf(item) : 0.5,
    seed: seedOf(item.url),
    stale,
    plantedAt: item.createdAt,
  };
}

const MINE: Record<ReturnType<typeof prNextStep>, [PlantKind, Tone, Urgency | undefined, string]> = {
  "fix-checks": ["wilt", "danger", "failing", "your PR, checks failing"],
  "resolve-conflicts": ["vines", "needs", "conflicts", "your PR, merge conflict"],
  "address-review": ["stake", "needs", "changes", "your PR, changes requested"],
  merge: ["fruit", "needs", "merge", "your PR, approved and ready to merge"],
  wait: ["stem", "calm", undefined, "your PR, awaiting review"],
  draft: ["seedling", "calm", undefined, "your PR, draft"],
};

function alertPlant(a: SecurityAlert): Plant {
  const [kind, tone, urgency]: [PlantKind, Tone, Urgency | undefined] =
    a.severity === "critical"
      ? ["beetle", "danger", "critical"]
      : a.severity === "high"
        ? ["beetlehigh", "needs", "high"]
        : ["aphids", "calm", undefined];
  const source = a.source === "dependabot" ? "Dependabot" : a.source === "code-scanning" ? "code scanning" : "secret scanning";
  const state = `${a.severity} ${source} alert`;
  return {
    id: a.url,
    kind,
    tone,
    urgency,
    repo: a.repo,
    url: a.url,
    title: a.title,
    number: a.number,
    detail: [state, a.detail].filter(Boolean).join(" · "),
    label: `Security alert in ${repoName(a.repo)}, ${state}: ${a.title}`,
    size: 0.5,
    seed: seedOf(a.url),
    stale: false,
    plantedAt: a.createdAt,
  };
}

/** Every plant, before beds and caps. Exported for the tests. */
export function plantsFor(input: GardenInput): Plant[] {
  const now = input.now ?? Date.now();
  const byUrl = new Map<string, Plant>();
  // An item in two sections (a review requested on your own PR) grows once, as its more urgent self.
  const add = (p: Plant) => {
    const had = byUrl.get(p.id);
    if (!had || rankOf(p) < rankOf(had)) byUrl.set(p.id, p);
  };

  for (const pr of input.review) add(itemPlant(pr, "bud", "needs", "reviews", "review requested from you", now));
  for (const pr of input.mine) {
    const [kind, tone, urgency, state] = MINE[prNextStep(pr)];
    add(itemPlant(pr, kind, tone, urgency, state, now));
  }
  for (const pr of input.incoming) {
    const bot = isDependabot(pr.author);
    add(itemPlant(pr, bot ? "bee" : "tagged", "calm", undefined, bot ? "Dependabot update" : `opened by ${pr.author}`, now));
  }
  for (const i of input.assigned) add(itemPlant(i, "weedmine", "needs", "assigned", "assigned to you", now));
  for (const i of input.untriaged) add(itemPlant(i, "weed", "calm", undefined, `unassigned, opened by ${i.author}`, now));
  for (const a of input.alerts ?? []) add(alertPlant(a));

  // Dry stalks: a bed's stale branches, raked up together.
  const branches = Map.groupBy(input.branches ?? [], (b) => b.repo);
  for (const [repo, list] of branches) {
    const safe = list.filter((b) => b.reason !== "idle").length;
    const state = `${plural(list.length, "stale branch", "stale branches")}${safe ? `, ${safe} safe to delete` : ""}`;
    add({
      id: `branches:${repo}`,
      kind: "stalks",
      tone: "calm",
      repo,
      url: `https://github.com/${repo}/branches/stale`,
      title: list.map((b) => b.name).join(", "),
      detail: state,
      label: `${state} in ${repoName(repo)}`,
      size: 0.5,
      seed: seedOf(`branches:${repo}`),
      stale: false,
      // First in its bed, whichever branches come and go, so the stalks never move.
      plantedAt: "",
    });
  }

  // A bird for each star or new watcher in the last day.
  for (const e of input.activity ?? []) {
    if (e.kind === "follow" || now - Date.parse(e.at) > VISIT_MS) continue;
    const did = e.kind === "star" ? "starred" : "is watching";
    add({
      id: `${e.kind}:${e.repo}:${e.user.login}`,
      kind: "bird",
      tone: "calm",
      repo: e.repo,
      url: e.user.url,
      title: `${e.user.login} ${did} ${repoName(e.repo)}`,
      detail: `a visitor · ${e.kind === "star" ? "a new star" : "a new watcher"}`,
      label: `A visitor: ${e.user.login} ${did} ${repoName(e.repo)}`,
      size: 0.5,
      seed: seedOf(`${e.kind}:${e.user.login}`),
      stale: false,
      plantedAt: e.at,
    });
  }

  // The gardener: Claude, at work on an issue you asked it to fix.
  for (const run of Object.values(input.runs ?? {})) {
    if (!isActiveRun(run, now)) continue;
    const issue = [...byUrl.values()].find((p) => p.issue && p.repo.toLowerCase() === run.repo.toLowerCase() && p.number === run.number);
    const state = run.state === "branch" ? "pushed a branch" : run.state === "working" ? "working on it" : "asked, not started yet";
    add({
      id: `claude:${run.repo}#${run.number}`,
      kind: "gardener",
      tone: "calm",
      repo: issue?.repo ?? run.repo,
      url: run.prUrl ?? (run.branch ? `https://github.com/${run.repo}/tree/${run.branch}` : run.commentUrl),
      title: `Claude, on #${run.number}${issue ? `: ${issue.title}` : ""}`,
      detail: `the gardener · ${state}`,
      label: `Claude is ${state} on issue ${run.number} in ${repoName(run.repo)}`,
      size: 0.5,
      seed: seedOf(`claude:${run.repo}#${run.number}`),
      stale: false,
      // Beside its issue.
      plantedAt: issue ? issue.plantedAt + "~" : run.requestedAt,
    });
  }

  return [...byUrl.values()];
}

/** Plants waiting on you, most urgent first, then the oldest first: what to tend first. */
const byUrgency = (a: Plant, b: Plant) => rankOf(a) - rankOf(b) || a.plantedAt.localeCompare(b.plantedAt);
/** A bed's plants in planting order, so a plant keeps its place when another changes. */
const byPlanting = (a: Plant, b: Plant) => a.plantedAt.localeCompare(b.plantedAt) || a.id.localeCompare(b.id);

/**
 * The garden: beds ordered by what's most urgent in them, each showing up to `BED_CAP` plants.
 * Plants waiting on you always make the cut; within a bed they keep planting order, so a live
 * change redraws a plant in place instead of reshuffling the bed.
 */
export function gardenFor(input: GardenInput): Garden {
  const only = input.repo?.toLowerCase();
  const all = plantsFor(input).filter((p) => !only || p.repo.toLowerCase() === only);
  const cap = input.repo ? BED_CAP_ALONE : BED_CAP;
  const beds: Bed[] = [];
  for (const [repo, plants] of Map.groupBy(all, (p) => p.repo)) {
    const chosen = plants.toSorted(byUrgency).slice(0, cap);
    beds.push({
      repo,
      plants: chosen.toSorted(byPlanting),
      more: plants.length - chosen.length,
      waiting: plants.filter((p) => p.urgency).length,
    });
  }
  const best = (b: Bed) => Math.min(...b.plants.map(rankOf));
  beds.sort((a, b) => best(a) - best(b) || b.waiting - a.waiting || a.repo.localeCompare(b.repo));
  return { beds, tend: all.filter((p) => p.urgency).toSorted(byUrgency), plants: all.length, ids: new Set(all.map((p) => p.id)) };
}
