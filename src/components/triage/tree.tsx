// The health tree: small in the logo, the tab and by each repo, large on Health.

import { useEffect } from "react";

import { rating } from "@/lib/score";
import { GLYPHS, growTree, stageOf, type LeafTone, type Stage } from "@/lib/tree";
import { cn } from "@/lib/utils";

/** Decorative: whatever holds it says the health in words. */
export function TreeGlyph({ stage, className }: { stage: Stage; className?: string }) {
  const { tone, wood, leaf } = GLYPHS[stage];
  return (
    <svg aria-hidden data-tone={tone} viewBox="0 0 24 24" className={cn("shrink-0 text-tone", className)}>
      <path d={wood} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
      {leaf ? (
        <path d={leaf} fill="currentColor" />
      ) : (
        <circle cx={12} cy={9} r={6.2} fill="none" stroke="currentColor" strokeWidth={1.6} strokeDasharray="2.6 2.6" />
      )}
    </svg>
  );
}

/** On the logo's black disc, whatever the theme, so these are the dark theme's tones. */
const ON_BLACK = { excellent: "#4ec583", good: "#4ec583", work: "#eaa94a", trouble: "#ff7b75" };

/** The app's logo: how everything is doing, at a glance. */
export function Logo({ value, className }: { value?: number; className?: string }) {
  const stage = stageOf(value);
  return (
    <span data-theme="dark" className={cn("grid shrink-0 place-items-center rounded-full bg-[#0a0a0a]", className)}>
      <TreeGlyph stage={stage} className="size-[72%]" />
    </span>
  );
}

/** The same in the browser tab, so you can tell from another one. */
export function useTabIcon(value: number | undefined) {
  const stage = stageOf(value);
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]');
    if (!link || stage === "unknown") return;
    const { wood, leaf } = GLYPHS[stage];
    const ink = ON_BLACK[stage];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="#0a0a0a"/><g transform="translate(4 4)"><path d="${wood}" fill="none" stroke="${ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="${leaf}" fill="${ink}"/></g></svg>`;
    link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }, [stage]);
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
