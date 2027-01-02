// The hero: a small inbox you can really clear. Each item weighs what it does in the app (src/lib/score.ts), so the
// tree and the page's tint answer as they would there.

import { RotateCcw } from "lucide-react";
import { useRef, useState } from "react";

import { HealthTree, useMood } from "@/components/triage/tree";
import { Button } from "@/components/ui/button";
import { healthOf, rating, type CauseId } from "@/lib/score";
import type { Tone } from "@/lib/workbench";

type Example = { id: string; title: string; state: string; repo: string; tone: Tone; action: string; cause: CauseId };

const EXAMPLES: Example[] = [
  {
    id: "key",
    title: "Exposed Stripe API key",
    state: "Critical",
    repo: "acme/api",
    tone: "crimson",
    action: "Revoke key",
    cause: "critical",
  },
  {
    id: "main",
    title: "Default branch fails",
    state: "CI: Failing",
    repo: "acme/storefront",
    tone: "crimson",
    action: "Re-run",
    cause: "main",
  },
  {
    id: "stream",
    title: "Stream large files instead of buffering",
    state: "Needs review",
    repo: "oss-lab/parser",
    tone: "blue",
    action: "Approve",
    cause: "review",
  },
  {
    id: "alert",
    title: "Slow pattern in a date parser",
    state: "Medium",
    repo: "acme/storefront",
    tone: "amber",
    action: "Dismiss",
    cause: "medium",
  },
  {
    id: "incoming",
    title: "Fix a typo in the setup guide",
    state: "Incoming",
    repo: "acme/storefront",
    tone: "slate",
    action: "Approve",
    cause: "incoming",
  },
];

/** As long as a cleared row takes to be struck out and fold (globals.css). */
const CLEAR_MS = 1_050;

export function TryIt() {
  const [cleared, setCleared] = useState<string[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const leaving = useRef<ReturnType<typeof setTimeout>[]>([]);
  const open = EXAMPLES.filter((e) => !cleared.includes(e.id));
  const health = healthOf(open.map((e) => e.cause));
  useMood(health);

  const clear = (id: string) => {
    setCleared((now) => [...now, id]);
    // The button you pressed is going: on to the next one, for the keyboard.
    const next = open[(open.findIndex((e) => e.id === id) + 1) % open.length];
    requestAnimationFrame(() => document.getElementById(next.id === id ? "again" : `do-${next.id}`)?.focus({ preventScroll: true }));
    leaving.current.push(setTimeout(() => setGone((now) => [...now, id]), CLEAR_MS));
  };
  const again = () => {
    // One still on its way out would leave after all.
    leaving.current.forEach(clearTimeout);
    leaving.current = [];
    setCleared([]);
    setGone([]);
  };

  return (
    <div>
      <HealthTree value={health} className="mx-auto w-76 max-w-[78%] sm:w-92" />
      <div className="mt-5 flex min-h-8 items-center justify-between gap-3">
        <p role="status" className="text-[15px] text-fg-body">
          {open.length === 0 ? (
            "All clear, and in blossom."
          ) : open.length === EXAMPLES.length ? (
            "Deal with these and watch the tree."
          ) : (
            <>
              <span data-tone={rating(health).tone} className="font-semibold text-tone">
                {rating(health).word}
              </span>
              , {open.length} to go.
            </>
          )}
        </p>
        {cleared.length > 0 && (
          <Button id="again" variant="ghost" size="sm" onClick={again} className="text-muted-foreground">
            <RotateCcw data-icon="inline-start" /> Start over
          </Button>
        )}
      </div>
      {/* As tall as all of them, so the page below stays where it is. */}
      <ul aria-label="Example inbox" className="mt-2 h-[16.25rem] border-t">
        {EXAMPLES.filter((e) => !gone.includes(e.id)).map((e) => {
          const done = cleared.includes(e.id);
          return (
            <li
              key={e.id}
              data-tone={e.tone}
              data-news={done ? "cleared" : undefined}
              style={{ "--wait": "0ms" } as React.CSSProperties}
              className="flex h-13 items-center gap-3"
            >
              <div className="min-w-0 flex-1">
                <div data-row-link className="truncate text-[15px] leading-6">
                  {e.title}
                </div>
                <p className="flex gap-3 truncate text-[13px] leading-5 text-muted-foreground">
                  <span className="text-tone">{e.state}</span>
                  <span>{e.repo}</span>
                </p>
              </div>
              <Button
                id={`do-${e.id}`}
                variant="outline"
                size="sm"
                disabled={done}
                onClick={() => clear(e.id)}
                aria-label={`${e.action}: ${e.title}`}
              >
                {e.action}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
