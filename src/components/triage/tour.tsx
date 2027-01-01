// The tour a newcomer gets once: a welcome, then five places on the real screen, lit up one after another.
// The page behind it is inert, so nothing in it can be pressed by mistake, and every step has a way out.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { createStore } from "@/client/store";
import { navigate, usePage } from "@/client/url";
import { Button } from "@/components/ui/button";
import { placeCard, spotlight } from "@/lib/tour";
import { cn } from "@/lib/utils";

import { Kbd } from "./chips";
import { overlay, railPeek } from "./context";
import { SmallTree } from "./tree";

/** Kept in this browser, like the other things you've set here. */
const toured = createStore(false, { key: "triage-toured", parse: (raw) => raw === true });
const running = createStore(false);

/** From the account menu or the command palette. */
export function startTour() {
  overlay.set(null);
  void navigate("/");
  // The menu it came from hands the focus back first.
  setTimeout(() => running.set(true), 150);
}

type Step = { title: string; text: React.ReactNode; target: () => Element | null; rail?: boolean };

const find = (selector: string) => () => document.querySelector(selector);
const isWide = () => matchMedia("(min-width: 64rem)").matches;
const hasKeys = () => matchMedia("(pointer: fine)").matches;

const STEPS: Step[] = [
  {
    title: "Start at the top",
    text: (
      <>
        Everything on GitHub that's waiting on you, most urgent first. Each item is in one group only, and leaves by itself once it's dealt
        with.<span className="lg:hidden"> Tap one to open it, with buttons for what you can do.</span>
      </>
    ),
    // On a small screen the list is all there is, so its first group stands for it.
    target: () => document.querySelector(isWide() ? "#stream" : "#stream section[id]"),
  },
  {
    title: "Deal with it here",
    text: "What you pick opens beside the list. Its first button is the next step, such as approve, merge or re-run. Approving, merging and commenting ask you first.",
    target: find("#item header"),
  },
  {
    title: "Look at one queue or repo",
    text: (
      <>
        <span className="max-xl:hidden">
          Pick one to see only that. Health and What changed are here too. The first button in the header shows and hides this.
        </span>
        <span className="xl:hidden">
          This opens all your queues and repos: pick one to see only that. Health and What changed are there too.
        </span>
      </>
    ),
    target: () => document.querySelector("[data-tour=rail]") ?? document.querySelector("[data-tour=rail-button]"),
    rail: true,
  },
  {
    title: "Keep the tree green",
    text: "It shows how your repos are doing: full and green when little is open, red and bare when a lot needs care. Click it to see what would help most.",
    target: find("[data-tour=health]"),
  },
  {
    title: "Find or do anything",
    text: (
      <>
        Search, switch repo or run an action from one box.
        <span className="pointer-coarse:hidden">
          {" "}
          <Kbd>/</Kbd> opens it, <Kbd>j</Kbd> and <Kbd>k</Kbd> move through the list, and <Kbd>?</Kbd> shows every shortcut.
        </span>
      </>
    ),
    target: find("[data-tour=search]"),
  },
];

const onScreen = (el: Element | null) => !!el && el.getBoundingClientRect().width > 0;

/** `health`: the overall score, once known. */
export function Tour({ health }: { health?: number }) {
  const page = usePage();
  const on = running.useValue();
  useEffect(() => {
    // Not over a page a link took you to: it starts when you get to the inbox.
    if (!page && !toured.get()) running.set(true);
  }, [page]);
  return on && !page ? createPortal(<Guide health={health} />, document.body) : null;
}

function Guide({ health }: { health?: number }) {
  // What isn't there has no step: with an empty inbox no item is open, for one.
  const [steps] = useState(() => STEPS.filter((s) => onScreen(s.target())));
  /** -1: the welcome. */
  const [at, setAt] = useState(-1);
  const step = steps.at(at === -1 ? steps.length : at);
  const last = at === steps.length - 1;
  const light = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const next = useRef<HTMLButtonElement>(null);

  const finish = () => {
    toured.set(true);
    running.set(false);
  };
  const go = (by: 1 | -1) => (by === 1 && last ? finish() : setAt(Math.max(at === -1 ? -1 : 0, at + by)));

  useEffect(() => {
    const root = document.getElementById("root")!;
    root.inert = true;
    return () => {
      root.inert = false;
      railPeek.set(false);
      // The arrow keys work from here.
      document.getElementById("stream")?.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    railPeek.set(step?.rail === true);
    next.current?.focus({ preventScroll: true });
  }, [step]);

  // Follows what it points at every frame: the rail opens, rows arrive, the window changes size.
  useLayoutEffect(() => {
    let frame = 0;
    let was = "";
    const follow = () => {
      frame = requestAnimationFrame(follow);
      if (!light.current || !card.current) return;
      const screen = { width: window.innerWidth, height: window.innerHeight };
      const found = step?.target();
      const target = found && onScreen(found) ? found.getBoundingClientRect() : undefined;
      const size = { width: card.current.offsetWidth, height: card.current.offsetHeight };
      const { left, top } = placeCard(target, size, screen);
      const lit = target ? spotlight(target, screen) : { left: screen.width / 2, top: screen.height / 2, width: 0, height: 0 };
      const now = [left, top, lit.left, lit.top, lit.width, lit.height].map(Math.round).join();
      if (now === was) return;
      was = now;
      // It opens in its place; only from there does it glide.
      const moving = [card.current, light.current];
      if (!placed.current) moving.forEach((el) => (el.style.transition = "none"));
      card.current.style.transform = `translate(${left}px, ${top}px)`;
      light.current.style.transform = `translate(${lit.left}px, ${lit.top}px)`;
      light.current.style.width = `${lit.width}px`;
      light.current.style.height = `${lit.height}px`;
      if (placed.current) return;
      placed.current = true;
      card.current.getBoundingClientRect(); // Applies it, before the transitions are back.
      moving.forEach((el) => (el.style.transition = ""));
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // Before the app's own shortcuts, and wherever the focus is.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const action = { Escape: finish, ArrowRight: () => go(1), ArrowLeft: () => go(-1) }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <>
      <div
        ref={light}
        aria-hidden
        data-lit={step !== undefined}
        className="tour-move tour-light pointer-events-none fixed top-0 left-0 z-50 rounded-lg"
      />
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className={cn(
          "tour-move tour-card fixed top-0 left-0 z-50 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-popover text-popover-foreground shadow-[0_16px_48px_-12px_rgb(0_0_0/0.5)]",
          step ? "w-85 p-5" : "w-100 p-7",
        )}
      >
        <div key={at} className="tour-text" aria-live="polite">
          {!step && <SmallTree value={health ?? 92} className="mb-5 size-16" />}
          <h2 id="tour-title" className={cn("font-semibold tracking-[-0.01em]", step ? "text-base" : "text-2xl")}>
            {step ? step.title : "Your inbox is ready"}
          </h2>
          <p id="tour-text" className={cn("text-fg-body", step ? "mt-1.5 text-sm" : "mt-2 text-[15px]")}>
            {step ? step.text : "A short tour shows you where things are and what to press. It takes less than a minute."}
          </p>
        </div>
        {step ? (
          <div className="mt-5 flex items-center gap-2">
            <span className="text-[13px] text-muted-foreground tabular-nums">
              {at + 1} of {steps.length}
            </span>
            {!last && (
              <Button variant="ghost" size="sm" className="-ml-1 text-muted-foreground" onClick={finish}>
                Skip tour
              </Button>
            )}
            <span className="ml-auto flex gap-2">
              {at > 0 && (
                <Button variant="outline" size="sm" onClick={() => go(-1)}>
                  Back
                </Button>
              )}
              <Button ref={next} size="sm" onClick={() => go(1)} title={hasKeys() ? "→" : undefined}>
                {last ? "Start triaging" : "Next"}
              </Button>
            </span>
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-2">
              <Button ref={next} onClick={() => go(1)} className="px-4">
                Show me around
              </Button>
              <Button variant="outline" onClick={finish} className="px-4">
                Skip the tour
              </Button>
            </div>
            <p className="mt-4 text-[13px] text-muted-foreground">You can take it any time from the menu under your picture.</p>
          </>
        )}
      </div>
    </>
  );
}
