// The six things to clear beside the big tree: made-up items from the app's demo, scored by the app's own rules.
import type { RepoOpen } from "@/lib/github/inbox";
import { moodOf, rating, scoreOf } from "@/lib/score";
import type { PullRequest } from "@/lib/triage";
import type { WorkItem } from "@/lib/workbench";

const pr = (home: "review" | "action", fields: Partial<PullRequest>) =>
  ({ kind: "pr", home, repo: "", pr: { checks: "passing", updatedAt: new Date().toISOString(), ...fields } }) as unknown as WorkItem;
const critical = { kind: "alert", home: "emergency", repo: "", alert: { severity: "critical" } } as unknown as WorkItem;

export const THINGS: { title: string; state: string; repo: string; tone: string; item?: WorkItem; main?: RepoOpen }[] = [
  { title: "Exposed Stripe API Key", state: "Critical", repo: "acme/api", tone: "crimson", item: critical },
  { title: "Prototype pollution in deep-merge utility", state: "Critical", repo: "acme/storefront", tone: "crimson", item: critical },
  {
    title: "Fix main, its checks are failing",
    state: "CI: Failing",
    repo: "acme/mobile",
    tone: "crimson",
    main: { repo: "acme/mobile", branch: { checks: "failing" } } as unknown as RepoOpen,
  },
  {
    title: "Checkout: support saved payment methods",
    state: "CI: Failing",
    repo: "acme/storefront",
    tone: "crimson",
    item: pr("action", { checks: "failing" }),
  },
  {
    title: "Tokens: add a high-contrast theme",
    state: "Merge conflicts",
    repo: "design-system-components",
    tone: "amber",
    item: pr("action", { mergeable: "CONFLICTING" } as Partial<PullRequest>),
  },
  {
    title: "Stream large files instead of buffering them",
    state: "Needs review",
    repo: "oss-lab/parser",
    tone: "blue",
    item: pr("review", {}),
  },
];

export type State = { value: number; word: string; tone: string; mood: string };

/** What the tree says for every combination. Bit `i` is set once thing `i` is cleared. Worked out at build time, so the page needs no rules. */
export const STATES: State[] = Array.from({ length: 1 << THINGS.length }, (_, cleared) => {
  const left = THINGS.filter((_, i) => !(cleared & (1 << i)));
  const { value } = scoreOf(
    left.flatMap((t) => t.item ?? []),
    left.flatMap((t) => t.main ?? []),
  );
  return { value, ...rating(value), mood: moodOf(value) };
});
