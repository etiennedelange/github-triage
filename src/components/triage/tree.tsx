// The health tree: small in the logo, the tab and by each repo, large on Health.

import { useEffect } from "react";

import { rating } from "@/lib/score";
import { growSmallTree, growTree, logoSvg, SMALL_BOX, SMALL_LIMBS, type LeafTone } from "@/lib/tree";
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

const LIMBS = [11, 7.5, 5, 3.2, 2, 1.4];
const LEAF_INK: Record<LeafTone, string> = { emerald: "text-emerald", amber: "text-amber", crimson: "text-crimson" };

export function HealthTree({ value, className }: { value: number; className?: string }) {
  const { wood, leaf, bloom } = growTree(value);
  return (
    <svg
      role="img"
      aria-label={`A tree for a health of ${value}: ${rating(value).word}`}
      viewBox="-16 0 432 392"
      className={cn("block h-auto", className)}
    >
      {wood.map((d, i) => (
        <path key={LIMBS[i]} d={d} fill="none" className="stroke-muted-foreground" strokeWidth={LIMBS[i]} strokeLinecap="round" />
      ))}
      {(Object.keys(leaf) as LeafTone[]).map((tone) => (
        <g key={tone} fill="currentColor" className={LEAF_INK[tone]}>
          <path d={leaf[tone][1]} style={{ fill: "color-mix(in srgb, currentColor 65%, var(--bg))" }} />
          <path d={leaf[tone][0]} />
        </g>
      ))}
      <path d={bloom} fill="#fff" />
    </svg>
  );
}
