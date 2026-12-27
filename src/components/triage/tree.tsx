// The health tree: small in the logo, the tab and by each repo, large on Health.

import { useEffect, useRef } from "react";

import { playTree, type PlayingTree } from "@/client/play-tree";
import { moodOf, rating } from "@/lib/score";
import { growSmallTree, logoSvg, SMALL_BOX, SMALL_LIMBS } from "@/lib/tree";
import { cn } from "@/lib/utils";

const toneOf = (value: number | undefined) => (value === undefined ? "slate" : rating(value).tone);

/** `undefined`: not checked yet, a dashed crown. Decorative: whatever holds it says the health in words. */
export function SmallTree({ value, className }: { value: number | undefined; className?: string }) {
  const { wood, leaf } = growSmallTree(value);
  const shade = "color-mix(in srgb, currentColor 62%, var(--bg))";
  // Bare, the wood is all there is to carry the colour.
  const bark = value === undefined || value < 50 ? "currentColor" : shade;
  return (
    <svg aria-hidden data-tone={toneOf(value)} viewBox={SMALL_BOX} className={cn("shrink-0 text-tone", className)}>
      {wood.map((d, i) => (
        <path key={SMALL_LIMBS[i]} d={d} fill="none" style={{ stroke: bark }} strokeWidth={SMALL_LIMBS[i]} strokeLinecap="round" />
      ))}
      {value === undefined && (
        <circle cx={200} cy={140} r={138} fill="none" stroke="currentColor" strokeWidth={24} strokeDasharray="46 40" />
      )}
      <path d={leaf[1]} style={{ fill: shade }} />
      <path d={leaf[0]} fill="currentColor" />
    </svg>
  );
}

/** The app's logo: how everything is doing, at a glance. */
export function Logo({ value, className }: { value: number | undefined; className?: string }) {
  return (
    <span data-tone={toneOf(value)} className={cn("grid shrink-0 place-items-center rounded-[25%] bg-tone/18", className)}>
      <SmallTree value={value} className="size-[81%]" />
    </span>
  );
}

/** The same in the browser tab, so you can tell from another one. */
export function useTabIcon(value: number | undefined) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    if (link && value !== undefined) link.href = `data:image/svg+xml,${encodeURIComponent(logoSvg(value))}`;
  }, [value]);
}

/** The surfaces take a breath of the same colour (globals.css), so the state is felt on every page. */
export function useMood(value: number | undefined) {
  useEffect(() => {
    if (value !== undefined) document.documentElement.style.setProperty("--mood", moodOf(value));
  }, [value]);
}

/** The large one: it sways, drops a leaf now and then, and sheds or grows the rest as the score moves. */
export function HealthTree({ value, className }: { value: number; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useRef<PlayingTree>(undefined);
  useEffect(() => {
    if (playing.current) playing.current.set(value);
    else playing.current = playTree(canvas.current!, value);
  }, [value]);
  useEffect(
    () => () => {
      playing.current?.stop();
      playing.current = undefined;
    },
    [],
  );
  return (
    <div
      role="img"
      aria-label={`A tree for a health of ${value}: ${rating(value).word}`}
      className={cn("relative aspect-432/392", className)}
    >
      {/* Wider than the tree, for leaves that blow away. */}
      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-y-0 left-[-7.5%] h-full w-[115%]" />
    </div>
  );
}
