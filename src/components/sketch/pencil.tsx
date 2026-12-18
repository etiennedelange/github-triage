import { useSyncExternalStore, type ReactNode } from "react";

import { FRAMES } from "@/sketch/plants";
import type { Layer, Layers } from "@/sketch/engine";

/**
 * The pencil: every stroke is nudged by noise and broken up by the paper's grain. Rendered once
 * (in App); drawings use it with `filter="url(#pencil)"`. From the portfolio's App.tsx.
 */
export function PencilFilter() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
      <defs>
        <filter id="pencil" x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="4" result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="d" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 3.2 0 0 0 -0.55" result="m" />
          <feComposite in="d" in2="m" operator="in" />
        </filter>
      </defs>
    </svg>
  );
}

// ---------- The boil: one clock for every drawing on the page ----------

const listeners = new Set<() => void>();
let tick = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let motion: MediaQueryList | undefined;
/** The reduced-motion query, made (and listened to) the first time anything asks. */
function media(): MediaQueryList | undefined {
  if (!motion && typeof matchMedia !== "undefined") {
    motion = matchMedia("(prefers-reduced-motion: reduce)");
    motion.addEventListener("change", onChange);
  }
  return motion;
}
/** Whether the reader asked for reduced motion: then drawings hold still. */
export const still = () => !!media()?.matches;
const notify = () => listeners.forEach((l) => l());

function schedule() {
  clearTimeout(timer);
  timer = undefined;
  // Nothing boils with no drawing on the page, under reduced motion, or in a hidden tab.
  if (!listeners.size || still() || document.visibilityState !== "visible") return;
  // 80–150 ms between frames, as on the portfolio.
  timer = setTimeout(
    () => {
      tick = (tick + 1) % FRAMES;
      notify();
      schedule();
    },
    80 + Math.random() * 70,
  );
}

function onChange() {
  if (still()) tick = 0;
  notify();
  schedule();
}

function subscribe(listener: () => void) {
  media();
  // The same function each time, so the browser keeps just one.
  document.addEventListener("visibilitychange", onChange);
  listeners.add(listener);
  if (!timer) schedule();
  return () => {
    listeners.delete(listener);
    if (!listeners.size) schedule();
  };
}

const noSubscribe = () => () => {};
const zero = () => 0;
const now = () => (still() ? 0 : tick);

/** The page's boil tick (0–3). Always 0 under reduced motion. Add a seed so plants don't all flip together. */
export function useBoil(on = true): number {
  return useSyncExternalStore(on ? subscribe : noSubscribe, on ? now : zero, zero);
}

// ---------- Drawing layers ----------

const STROKES: Partial<Record<Layer, { stroke: string; width: number; opacity?: number }>> = {
  hat: { stroke: "var(--pen)", width: 0.9, opacity: 0.55 },
  ink: { stroke: "var(--pen)", width: 1.7 },
  col: { stroke: "var(--plant-col, var(--c1))", width: 1.9 },
  c2: { stroke: "var(--c2)", width: 1.8 },
  c3: { stroke: "var(--c3)", width: 1.8 },
  c4: { stroke: "var(--c4)", width: 1.8 },
};
const ORDER: Layer[] = ["hat", "c4", "ink", "c3", "c2", "col"];

/** One drawing's pencil layers, through the pencil filter. */
export function Strokes({ d, children }: { d: Layers; children?: ReactNode }) {
  return (
    <g filter="url(#pencil)" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {ORDER.map((k) => {
        const s = STROKES[k]!;
        return d[k] ? <path key={k} d={d[k]} stroke={s.stroke} strokeWidth={s.width} opacity={s.opacity} /> : null;
      })}
      {children}
    </g>
  );
}
