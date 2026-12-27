// The health score as a tree: full and green when all is well, bare when it isn't. Pure, for the tests.

import { rating } from "./score";
import type { Tone } from "./workbench";

// ---------- Small: a glyph per stage, on a 24 px grid ----------

export type Stage = "excellent" | "good" | "work" | "trouble" | "unknown";

/** `undefined`: not everything has been checked yet. */
export function stageOf(value: number | undefined): Stage {
  if (value === undefined) return "unknown";
  if (value >= 90) return "excellent";
  if (value >= 75) return "good";
  return value >= 50 ? "work" : "trouble";
}

const disc = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/** Each has its own shape, so it reads without its colour. `leaf` is filled and `wood` stroked. */
export const GLYPHS: Record<Stage, { tone: Tone; wood: string; leaf?: string }> = {
  excellent: { tone: "emerald", wood: "M12 22V13", leaf: disc(12, 7.4, 5.6) + disc(6.9, 10.9, 4.3) + disc(17.1, 10.9, 4.3) },
  good: {
    tone: "emerald",
    wood: "M12 22V9M12 17.6L7.8 12.4M12 17.6L16.2 12.4",
    leaf: disc(7.4, 10.2, 3.7) + disc(12.2, 6, 4) + disc(17, 10.2, 3.7),
  },
  work: {
    tone: "amber",
    wood: "M12 22V14.5L7.4 10M12 16L15.4 7M13.4 13.4L18 12.8",
    leaf: disc(6.6, 9.2, 3) + disc(15.6, 5.8, 3.3) + disc(18.6, 12.6, 1.9) + disc(5.4, 21, 1.1),
  },
  trouble: {
    tone: "crimson",
    wood: "M12.4 22C12.6 18.5 12 16.5 11.2 13.4L6 6.6M11.2 13.4L13 4.4M12.3 17.4L18.4 11M8.6 10L4 11.4M12.1 8.8L15.8 5.4",
    leaf: disc(19, 9.6, 1.5) + disc(6, 21, 1.1) + disc(17.6, 21, 1.1),
  },
  /** Its crown is a dashed outline. */
  unknown: { tone: "slate", wood: "M12 22V15.5" },
};

// ---------- Large: grown from the score ----------

export type LeafTone = "emerald" | "amber" | "crimson";
/** Path data in a 400 x 392 box. `wood`: trunk first, then ever thinner limbs. `leaf`: two shades of each tone. */
export type Tree = { wood: string[]; leaf: Record<LeafTone, [string, string]>; bloom: string };

/** How much of the crown is out, by health from 0 to 1. */
const CROWN = [
  [0, 0],
  [0.2, 0.03],
  [0.4, 0.12],
  [0.5, 0.24],
  [0.75, 0.7],
  [0.9, 0.95],
  [1, 1.1],
];
/** How many leaves a limb has, by how far out it is. */
const LEAVES = [0, 0, 0, 4, 5, 7];
const TIPS = LEAVES.length - 1;
const FALLEN = 34;

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** Numbers from 0 to 1, the same every time: it's one tree that changes, never a different one. */
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function growTree(score: number): Tree {
  const random = seeded(11);
  const health = clamp(score / 100);
  const ill = 1 - health;
  const next = Math.max(
    1,
    CROWN.findIndex(([at]) => at >= health),
  );
  const [[fromAt, from], [toAt, to]] = [CROWN[next - 1], CROWN[next]];
  const crown = from + ((health - fromAt) / (toAt - fromAt)) * (to - from);

  const f = (n: number) => n.toFixed(1);
  const wood = LEAVES.map(() => "");
  const leaf: Tree["leaf"] = { emerald: ["", ""], amber: ["", ""], crimson: ["", ""] };
  let bloom = "";
  // Leaves turn one by one around where the rating changes. The nudge keeps "Good" looking good.
  const toneAt = (h: number) => rating(clamp(h) * 100).tone as LeafTone;

  const addLeaf = (x: number, y: number, angle: number, size: number, tone: LeafTone, shade: 0 | 1) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const p = (u: number, v: number) => `${f(x + (u * c - v * s) * size)} ${f(y + (u * s + v * c) * size)}`;
    leaf[tone][shade] += `M${p(0, 0)}Q${p(0.45, -0.62)} ${p(1.25, 0)}Q${p(0.45, 0.62)} ${p(0, 0)}Z`;
  };

  const grow = (x: number, y: number, toward: number, length: number, depth: number) => {
    const side = Math.cos(toward) >= 0 ? 1 : -1;
    // Unwell, limbs sag outwards and shorten.
    const angle = toward + side * ill * 0.13 * depth;
    const l = length * (1 - ill * 0.16);
    const x2 = x + Math.cos(angle) * l;
    const y2 = y + Math.sin(angle) * l;
    const bow = (random() - 0.5) * length * 0.28;
    wood[depth] +=
      `M${f(x)} ${f(y)}Q${f((x + x2) / 2 - Math.sin(angle) * bow)} ${f((y + y2) / 2 + Math.cos(angle) * bow)} ${f(x2)} ${f(y2)}`;

    for (let i = 0; i < LEAVES[depth]; i++) {
      const along = depth === TIPS ? 0.3 + 0.7 * random() : random();
      // Always drawn, whatever the score, so the rest of the tree doesn't change with it.
      const [dx, dy, turn, order, size, tint, shade, flower] = Array.from({ length: 8 }, random);
      const out = clamp((crown - order) / 0.1);
      const lx = x + (x2 - x) * along + (dx - 0.5) * 13;
      const ly = y + (y2 - y) * along + (dy - 0.5) * 13;
      if (out > 0) {
        // Well, leaves reach up and out. Unwell, they hang.
        const hang = angle + (turn - 0.5) * 2.4 + side * ill * 0.9;
        addLeaf(lx, ly, hang, (9 + size * 5) * out, toneAt(health + 0.025 + (tint - 0.5) * 0.13), shade < 0.42 ? 1 : 0);
      }
      if (flower < 0.09 && health > 0.96) bloom += disc(+f(lx), +f(ly), +f(2.9 * clamp((health - 0.96) / 0.04)));
    }
    if (depth === TIPS) return;
    const forks = depth === 0 ? [-0.62, -0.08, 0.56] : depth < 3 ? [-0.46, 0.44] : [-0.42, 0.46];
    for (const fork of forks) {
      const to = angle + fork * (1 + ill * 0.12) + (random() - 0.5) * 0.3;
      grow(x2, y2, to, length * (0.76 + random() * 0.1) * (depth === 0 ? 0.96 : 1), depth + 1);
    }
  };
  grow(200, 366, -Math.PI / 2 + ill * 0.1, 86, 0);

  // What it dropped: most in the middle of the scale. At the bottom they've blown away.
  const fallen = ill > 0.08 && ill < 0.89 ? Math.sin(Math.PI * ill * 1.12) * FALLEN : 0;
  for (let i = 0; i < fallen; i++) {
    const [x, x2, y, turn, size, tint] = Array.from({ length: 6 }, random);
    const lie = (turn - 0.5) * 0.7 + (turn > 0.5 ? Math.PI : 0);
    const tone = toneAt(Math.min(0.74, health + (tint - 0.5) * 0.13));
    addLeaf(70 + (x + x2) * 130, 367 + y * 11, lie, (7 + size * 3) * clamp(fallen - i), tone, size < 0.5 ? 1 : 0);
  }
  return { wood, leaf, bloom };
}
