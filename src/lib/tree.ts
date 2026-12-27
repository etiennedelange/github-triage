// The health score as a tree: full and green when all is well, bare when it isn't. Pure, for the tests.

import { rating } from "./score";
import type { Tone } from "./workbench";

// ---------- Large: every leaf, for Health ----------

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

const disc = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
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

function crownAt(health: number, points: number[][]) {
  const next = Math.max(
    1,
    points.findIndex(([at]) => at >= health),
  );
  const [[fromAt, from], [toAt, to]] = [points[next - 1], points[next]];
  return from + ((health - fromAt) / (toAt - fromAt)) * (to - from);
}

export function growTree(score: number): Tree {
  const random = seeded(11);
  const health = clamp(score / 100);
  const ill = 1 - health;
  const crown = crownAt(health, CROWN);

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

// ---------- Small: the same tree with only its main limbs and a few big leaves, to read at 16 px ----------

/** `leaf`: two shades. */
export type SmallTree = { wood: string[]; leaf: [string, string] };

/** Fits every small tree, with its strokes. */
export const SMALL_BOX = "-30 -30 460 440";
export const SMALL_LIMBS = [34, 25, 18];

/** As `CROWN`, but thinner at "Good": with this few leaves a small step wouldn't show. */
const SMALL_CROWN = [
  [0, 0],
  [0.2, 0.06],
  [0.4, 0.2],
  [0.5, 0.36],
  [0.75, 0.56],
  [0.9, 1],
  [1, 1.1],
];
const SMALL_LEAVES = 60;

/** `undefined`: not everything has been checked yet. Only the trunk and its forks, for a dashed crown to go round. */
export function growSmallTree(score: number | undefined): SmallTree {
  const random = seeded(11);
  const health = clamp((score ?? 80) / 100);
  const ill = 1 - health;
  const last = score === undefined ? 1 : 2;
  const f = (n: number) => n.toFixed(1);
  const wood = Array.from({ length: last + 1 }, () => "");
  const leaf: SmallTree["leaf"] = ["", ""];
  const tips: { x: number; y: number; dx: number; dy: number; angle: number; side: number }[] = [];

  const grow = (x: number, y: number, toward: number, length: number, depth: number) => {
    const side = Math.cos(toward) >= 0 ? 1 : -1;
    const angle = toward + side * ill * 0.13 * depth;
    const l = length * (1 - ill * 0.16);
    const [dx, dy] = [Math.cos(angle) * l, Math.sin(angle) * l];
    const bow = (random() - 0.5) * length * 0.28;
    wood[depth] +=
      `M${f(x)} ${f(y)}Q${f(x + dx / 2 - Math.sin(angle) * bow)} ${f(y + dy / 2 + Math.cos(angle) * bow)} ${f(x + dx)} ${f(y + dy)}`;
    if (depth === last) {
      tips.push({ x, y, dx, dy, angle, side });
      return;
    }
    for (const fork of depth === 0 ? [-0.66, -0.04, 0.62] : [-0.46, 0.44]) {
      grow(x + dx, y + dy, angle + fork * (1 + ill * 0.12) + (random() - 0.5) * 0.24, length * 0.8, depth + 1);
    }
  };
  grow(200, 380, -Math.PI / 2 + ill * 0.1, 128, 0);
  if (score === undefined) return { wood, leaf };

  const addLeaf = (x: number, y: number, angle: number, size: number, shade: 0 | 1) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const p = (u: number, v: number) => `${f(x + (u * c - v * s) * size)} ${f(y + (u * s + v * c) * size)}`;
    leaf[shade] += `M${p(0, 0)}Q${p(0.45, -0.8)} ${p(1.2, 0)}Q${p(0.45, 0.8)} ${p(0, 0)}Z`;
  };
  // They fall in turn, a limb at a time, so each step down the scale shows.
  const crown = crownAt(health, SMALL_CROWN);
  const scatter = seeded(5);
  for (let i = 0; i < SMALL_LEAVES; i++) {
    const { x, y, dx, dy, angle, side } = tips[(i * 5) % tips.length];
    const [along, jx, jy, turn, size, shade] = Array.from({ length: 6 }, scatter);
    const out = clamp((crown - i / SMALL_LEAVES) / 0.08);
    if (out < 0.4) continue; // Too small to be more than a speck.
    const at = 0.45 + along * 0.75;
    const hang = angle + (turn - 0.5) * 2.6 + side * ill * 0.9;
    addLeaf(x + dx * at + (jx - 0.5) * 58, y + dy * at + (jy - 0.5) * 58, hang, 56 * (0.85 + size * 0.3) * out, shade < 0.35 ? 1 : 0);
  }
  if (ill > 0.25 && ill < 0.85) for (const x of [84, 290]) addLeaf(x, 380, 0.1, 39, 0);
  return { wood, leaf };
}

/** Ink and its darker shade, for a dark tab bar and a light one. The page's own colours don't reach an icon. */
const TAB_INK: Partial<Record<Tone, string[]>> = {
  emerald: ["#4ec583", "#35855a", "#0d6b3a", "#659f81"],
  amber: ["#eaa94a", "#966f34", "#855000", "#b08f5d"],
  crimson: ["#ff7b75", "#a3534f", "#b91c28", "#d06f77"],
};

/** The logo as an SVG file, for the browser tab. `public/favicon.svg` is this at 92, until the score is in. */
export function logoSvg(value: number) {
  const { wood, leaf } = growSmallTree(value);
  const [ink, shade, lightInk, lightShade] = TAB_INK[rating(value).tone]!;
  const limbs = wood.map((d, i) => `<path class="${value < 50 ? "i" : "s"}" d="${d}" stroke-width="${SMALL_LIMBS[i]}"/>`).join("");
  const colours = (i: string, s: string) => `.t,.l{fill:${i}}.d{fill:${s}}.i{stroke:${i}}.s{stroke:${s}}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><style>${colours(lightInk, lightShade)}` +
    `@media (prefers-color-scheme:dark){${colours(ink, shade)}}</style>` +
    `<rect class="t" width="32" height="32" rx="8" fill-opacity=".18"/>` +
    `<svg x="3" y="3" width="26" height="26" viewBox="${SMALL_BOX}"><g fill="none" stroke-linecap="round">${limbs}</g>` +
    `<path class="d" d="${leaf[1]}"/><path class="l" d="${leaf[0]}"/></svg></svg>`
  );
}
