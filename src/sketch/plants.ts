// The garden's vocabulary: one drawing per plant state, as strokes for the sketch engine. Drawn
// standing on the soil at (0, 0), growing up (negative y), about 80 units tall. The `col` layer is
// the plant's own colour, which the caller picks (orange when it needs you, red for danger).
// The source drawings are on the design canvas "Triage garden", board 2.

import { draw, ease, morph, RNG, type Layers, type Pt, type Stroke } from "./engine";

export const PLANT_KINDS = [
  "seedling",
  "stem",
  "bud",
  "wilt",
  "fruit",
  "stake",
  "vines",
  "tagged",
  "bee",
  "weed",
  "weedmine",
  "beetle",
  "beetlehigh",
  "aphids",
  "stalks",
  "bird",
  "gardener",
  "calm",
] as const;
export type PlantKind = (typeof PLANT_KINDS)[number];

/** Stems this tall at most; `size` (0–1) picks within the range. */
const MIN_H = 44;
const MAX_H = 84;

/**
 * The strokes for one plant. `seed` gives each plant its own lean and leaves; `size` (0–1) its
 * height, so a big pull request grows taller.
 */
export function plantStrokes(kind: PlantKind, seed: number, size = 0.5): Stroke[] {
  const S: Stroke[] = [];
  const L = (p: Pt[], k: Stroke["k"] = "ink") => S.push({ p, k });
  const leaf = (x: number, y: number, a: number, len: number, w: number, k?: Stroke["k"]) => {
    const cx = x + Math.cos(a) * len * 0.5;
    const cy = y + Math.sin(a) * len * 0.5;
    const px = -Math.sin(a) * w;
    const py = Math.cos(a) * w;
    L(
      [
        [x, y],
        [cx + px, cy + py],
        [x + Math.cos(a) * len, y + Math.sin(a) * len],
        [cx - px, cy - py],
        [x, y],
      ],
      k,
    );
  };
  const circ = (x: number, y: number, rx: number, ry: number, k: Stroke["k"] = "ink", n = 10) => {
    const p: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * Math.PI * 2;
      p.push([x + Math.cos(t) * rx, y + Math.sin(t) * ry]);
    }
    L(p, k);
  };
  const r = RNG(seed * 9973 + 11);
  const h = MIN_H + (MAX_H - MIN_H) * Math.min(1, Math.max(0, size)) + (r() - 0.5) * 8;
  const b = (r() - 0.5) * 8;
  const stem = () =>
    L([
      [0, 0],
      [b * 0.3, -h * 0.35],
      [b * 0.7, -h * 0.7],
      [b, -h],
    ]);
  const leaves = () => {
    leaf(b * 0.25, -h * 0.3, -2.5, 17, 5);
    leaf(b * 0.5, -h * 0.55, -0.6, 15, 4.5);
  };
  const top = () => {
    leaf(b, -h, -2.2, 10, 3.5);
    leaf(b, -h, -0.9, 10, 3.5);
  };
  const plant = () => {
    stem();
    leaves();
  };
  const weed = () => {
    for (const a of [-2.95, -2.35, -0.8, -0.2]) {
      const p: Pt[] = [[0, 0]];
      for (let i = 1; i <= 6; i++) {
        const d = (i / 6) * 21;
        const o = (i % 2 ? 6 : 2) * (1 - i / 7);
        p.push([Math.cos(a) * d - Math.sin(a) * o, Math.sin(a) * d + Math.cos(a) * o]);
      }
      p.push([0, 0]);
      L(p);
    }
    const sx = 3;
    const sy = -h * 0.62;
    L([
      [0, 0],
      [2, -h * 0.35],
      [sx, sy],
    ]);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2;
      L(
        [
          [sx, sy],
          [sx + Math.cos(a) * 9, sy + Math.sin(a) * 9],
        ],
        "hat",
      );
    }
    circ(sx, sy, 2, 2, "ink", 6);
  };
  const beetle = (k: Stroke["k"], s: number) => {
    circ(0, -9 * s, 13 * s, 9 * s, k, 14);
    L(
      [
        [0, -18 * s],
        [0, 0],
      ],
      k,
    );
    circ(-15 * s, -9 * s, 4 * s, 3.5 * s, k, 8);
    for (const x of [-6, 0, 6]) {
      L(
        [
          [x * s, -1 * s],
          [(x - 3) * s, 5 * s],
        ],
        k,
      );
      L(
        [
          [x * s, -17 * s],
          [(x - 3) * s, -23 * s],
        ],
        k,
      );
    }
    L(
      [
        [-18 * s, -11 * s],
        [-24 * s, -17 * s],
      ],
      k,
    );
    L(
      [
        [-18 * s, -7 * s],
        [-25 * s, -5 * s],
      ],
      k,
    );
    circ(5 * s, -12 * s, 1.6, 1.6, k, 6);
    circ(-5 * s, -6 * s, 1.6, 1.6, k, 6);
  };

  switch (kind) {
    case "seedling":
      L([
        [0, 0],
        [1, -12],
        [0, -22],
      ]);
      leaf(0, -22, -2.7, 12, 4);
      leaf(0, -22, -0.45, 12, 4);
      break;
    case "stem":
      plant();
      top();
      break;
    case "bud": {
      plant();
      const x = b;
      const y = -h;
      L(
        [
          [x, y],
          [x + 6, y - 7],
          [x + 2, y - 17],
          [x, y - 21],
          [x - 2, y - 17],
          [x - 6, y - 7],
          [x, y],
        ],
        "col",
      );
      L(
        [
          [x, y - 4],
          [x, y - 17],
        ],
        "col",
      );
      L([
        [x - 3, y + 1],
        [x - 9, y - 7],
      ]);
      L([
        [x + 3, y + 1],
        [x + 9, y - 7],
      ]);
      break;
    }
    case "wilt": {
      L([
        [0, 0],
        [1, -h * 0.45],
        [5, -h * 0.8],
        [14, -h * 0.92],
        [22, -h * 0.8],
        [25, -h * 0.62],
      ]);
      leaf(1, -h * 0.28, 2.4, 15, 4.5);
      leaf(2, -h * 0.42, 0.75, 15, 4.5);
      const hx = 25;
      const hy = -h * 0.62;
      for (const a of [0.75, 1.2, 1.65, 2.1, 2.55]) leaf(hx, hy, a, 11, 3, "col");
      circ(hx, hy, 2.5, 2.5, "col", 6);
      break;
    }
    case "fruit":
      plant();
      top();
      L([
        [b * 0.6, -h * 0.62],
        [9, -h * 0.62],
        [14, -h * 0.55],
      ]);
      circ(14, -h * 0.55 + 9, 8, 8.5, "col", 12);
      L(
        [
          [10, -h * 0.55 + 6],
          [11.5, -h * 0.55 + 10],
        ],
        "col",
      );
      L([
        [b * 0.8, -h * 0.82],
        [-5, -h * 0.84],
        [-9, -h * 0.8],
      ]);
      circ(-9, -h * 0.8 + 7, 6, 6.5, "col", 10);
      break;
    case "stake":
      L([
        [-13, 6],
        [-13, -h - 8],
      ]);
      L(
        [
          [-15, 6],
          [-15, -h - 8],
        ],
        "hat",
      );
      plant();
      top();
      for (const f of [0.4, 0.75]) {
        const y = -h * f;
        L(
          [
            [-13, y - 2],
            [b * f, y],
            [-13, y + 3],
          ],
          "col",
        );
        L(
          [
            [-13, y - 2],
            [-17, y - 5],
          ],
          "col",
        );
      }
      break;
    case "vines": {
      plant();
      top();
      const p: Pt[] = [];
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        p.push([Math.sin(t * 15) * (6 + t * 4) + b * t, 4 - t * (h + 6)]);
      }
      L(p, "col");
      L(
        [
          [b - 4, -h - 2],
          [b - 11, -h - 9],
          [b - 6, -h - 13],
          [b - 3, -h - 8],
        ],
        "col",
      );
      break;
    }
    case "tagged":
      plant();
      top();
      L(
        [
          [b * 0.6, -h * 0.6],
          [10, -h * 0.56],
          [14, -h * 0.5],
        ],
        "hat",
      );
      L([
        [14, -h * 0.5],
        [27, -h * 0.46],
        [26, -h * 0.37],
        [13, -h * 0.41],
        [14, -h * 0.5],
      ]);
      circ(16, -h * 0.46, 1, 1, "ink", 6);
      break;
    case "bee": {
      plant();
      top();
      const x = 17;
      const y = -h - 8;
      circ(x, y, 6.5, 4, "ink", 10);
      L([
        [x - 1.5, y - 4],
        [x - 1.5, y + 4],
      ]);
      L([
        [x + 2, y - 3.6],
        [x + 2, y + 3.6],
      ]);
      circ(x - 2, y - 7, 3, 4, "hat", 8);
      circ(x + 2.5, y - 7, 3, 4, "hat", 8);
      L(
        [
          [-24, y + 16],
          [-16, y + 8],
          [-9, y + 15],
          [-2, y + 6],
          [8, y + 2],
        ],
        "hat",
      );
      break;
    }
    case "weed":
      weed();
      break;
    case "weedmine": {
      weed();
      const x = 2.5;
      const y = -h * 0.36;
      L(
        [
          [x, y],
          [x - 9, y - 5],
          [x - 9, y + 3],
          [x, y],
        ],
        "col",
      );
      L(
        [
          [x, y],
          [x + 9, y - 5],
          [x + 9, y + 3],
          [x, y],
        ],
        "col",
      );
      L(
        [
          [x, y],
          [x - 4, y + 11],
        ],
        "col",
      );
      L(
        [
          [x, y],
          [x + 4, y + 11],
        ],
        "col",
      );
      break;
    }
    case "beetle":
      beetle("col", 1);
      break;
    case "beetlehigh":
      beetle("col", 0.8);
      break;
    case "aphids":
      circ(-9, -3, 3.2, 2.2, "ink", 8);
      circ(2, -7, 3, 2, "ink", 8);
      circ(11, -2, 2.6, 1.9, "ink", 8);
      L(
        [
          [-11, -1],
          [-13, 1],
        ],
        "hat",
      );
      L(
        [
          [0, -5],
          [-2, -3],
        ],
        "hat",
      );
      L(
        [
          [9, 0],
          [8, 2],
        ],
        "hat",
      );
      break;
    case "stalks":
      L(
        [
          [-10, 0],
          [-9, -30],
          [-3, -45],
        ],
        "c4",
      );
      L(
        [
          [-9, -28],
          [-17, -37],
        ],
        "c4",
      );
      L(
        [
          [6, 0],
          [7, -26],
          [15, -21],
        ],
        "c4",
      );
      leaf(14, -2, -0.15, 12, 3.5, "c4");
      leaf(-22, -1, 0.25, 10, 3, "c4");
      break;
    case "bird":
      L(
        [
          [0, 0],
          [0, -20],
        ],
        "c4",
      );
      L(
        [
          [-16, -20],
          [18, -20],
        ],
        "c4",
      );
      L([
        [-12, -31],
        [-6, -37],
        [4, -37],
        [10, -32],
        [4, -27],
        [-6, -27],
        [-12, -31],
      ]);
      circ(8, -39, 4, 4, "ink", 8);
      L([
        [12, -40],
        [16, -39],
        [12, -37.5],
      ]);
      L([
        [-12, -31],
        [-20, -35],
      ]);
      L([
        [-12, -31],
        [-20, -28],
      ]);
      L(
        [
          [-4, -32],
          [2, -34],
          [6, -31],
        ],
        "hat",
      );
      L([
        [-1, -27],
        [-1, -21],
      ]);
      L([
        [3, -27],
        [3, -21],
      ]);
      break;
    case "gardener":
      circ(0, -62, 6, 6, "c3", 10);
      L(
        [
          [-11, -65],
          [11, -65],
        ],
        "c3",
      );
      L(
        [
          [-6, -65],
          [-5, -72],
          [5, -72],
          [6, -65],
        ],
        "c3",
      );
      L(
        [
          [0, -56],
          [1, -28],
        ],
        "c3",
      );
      L(
        [
          [0, -49],
          [10, -40],
          [18, -35],
        ],
        "c3",
      );
      L(
        [
          [0, -49],
          [-9, -41],
        ],
        "c3",
      );
      L(
        [
          [18, -35],
          [22, -29],
        ],
        "c3",
      );
      L(
        [
          [22, -29],
          [27, -22],
          [21, -23],
          [22, -29],
        ],
        "c3",
      );
      L(
        [
          [1, -28],
          [-7, 0],
        ],
        "c3",
      );
      L(
        [
          [1, -28],
          [8, 0],
        ],
        "c3",
      );
      break;
    case "calm":
      for (const [x1, y1] of [
        [-4, -13],
        [1, -17],
        [5, -11],
      ] as Pt[])
        L(
          [
            [0, 0],
            [x1, y1],
          ],
          "hat",
        );
      L(
        [
          [3, 0],
          [9, -9],
        ],
        "hat",
      );
      break;
  }
  return S;
}

/** Boil frames per drawing: the portfolio's four. */
export const FRAMES = 4;
const WOBBLE = 1.3;

const cache = new Map<string, Layers[]>();
/** About 6 beds of 12 plants in a few states each; the oldest unused frames go first. */
const CACHE_SIZE = 400;

/**
 * A plant's four boil frames as SVG path strings, computed once per kind, seed and size: a boil
 * tick only swaps which frame is shown (the plan's "Performance").
 */
/** Sizes in steps of 0.05: enough for the eye, and few enough to cache. */
export const snapSize = (size: number) => Math.round(size * 20) / 20;

export function plantFrames(kind: PlantKind, seed: number, size = 0.5): Layers[] {
  const s = snapSize(size);
  const key = `${kind}:${seed}:${s}`;
  let frames = cache.get(key);
  if (frames) {
    // Most recently used last, so eviction takes the stalest.
    cache.delete(key);
  } else {
    const strokes = plantStrokes(kind, seed, s);
    frames = Array.from({ length: FRAMES }, (_, t) => draw(strokes, seed * 31 + t * 7919 + 1, WOBBLE, 1));
    if (cache.size >= CACHE_SIZE) cache.delete(cache.keys().next().value!);
  }
  cache.set(key, frames);
  return frames;
}

/** A plant's look: what it is, and how big. */
export type PlantShape = { kind: PlantKind; size: number };

/** A new plant starts as this: a seed just through the soil. */
const SPROUT: PlantShape = { kind: "seedling", size: 0 };

/**
 * One frame of a plant turning from one look into another at t (0–1): a bud opening into fruit,
 * a wilted stem standing up. With no `from`, the plant sprouts from a seedling. Not cached: it's
 * drawn only for the few plants that change, for the moment they change.
 */
export function plantMorph(from: PlantShape | null, to: PlantShape, seed: number, t: number, frame: number): Layers {
  return plantMorphPlan(from, to, seed)(t, frame);
}

/**
 * plantMorph for an animation: both drawings are made once, then each frame only blends and
 * inks them. Sizes snap as plantFrames' do, so the last frame is the plant's own drawing.
 */
export function plantMorphPlan(from: PlantShape | null, to: PlantShape, seed: number): (t: number, frame: number) => Layers {
  const a = from ?? SPROUT;
  const A = plantStrokes(a.kind, seed, snapSize(a.size));
  const B = plantStrokes(to.kind, seed, snapSize(to.size));
  return (t, frame) => draw(morph(A, B, ease(t)), seed * 31 + frame * 7919 + 1, WOBBLE, 1);
}

/** A stable number for a string (a plant's URL), so a plant keeps its look between visits. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------- Species: what a bed is, chosen by Claude from this list and drawn here ----------

export const SPECIES = ["fern", "cactus", "sunflower", "ivy", "tulip", "bamboo", "mushroom", "succulent"] as const;
export type SpeciesName = (typeof SPECIES)[number];

/** A small drawing of a bed's species, about 60 tall, standing on (0, 0). */
export function speciesStrokes(species: SpeciesName, seed: number): Stroke[] {
  const S: Stroke[] = [];
  const L = (p: Pt[], k: Stroke["k"] = "ink") => S.push({ p, k });
  const r = RNG(seed * 7919 + 3);
  const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, k: Stroke["k"] = "ink", n = 10) =>
    L(
      Array.from({ length: n + 1 }, (_, i): Pt => {
        const t = a0 + ((a1 - a0) * i) / n;
        return [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
      }),
      k,
    );
  const leaf = (x: number, y: number, a: number, len: number, w: number, k: Stroke["k"] = "c3") => {
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    L(
      [
        [x, y],
        [x + dx * len * 0.5 - dy * w, y + dy * len * 0.5 + dx * w],
        [x + dx * len, y + dy * len],
        [x + dx * len * 0.5 + dy * w, y + dy * len * 0.5 - dx * w],
        [x, y],
      ],
      k,
    );
  };
  switch (species) {
    case "fern":
      for (const side of [-1, 1])
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + side * (0.35 + i * 0.35);
          L(
            [
              [0, 0],
              [Math.cos(a) * 30, -20 - i * 6],
              [Math.cos(a) * 44, Math.sin(a) * 44 + 6],
            ],
            "c3",
          );
          for (let j = 1; j < 5; j++) leaf(Math.cos(a) * 9 * j, -8 * j + i * 2, a - side * 0.9, 7, 2);
        }
      break;
    case "cactus":
      L(
        [
          [-7, 0],
          [-8, -48],
          [0, -56],
          [8, -48],
          [7, 0],
        ],
        "c3",
      );
      L(
        [
          [-8, -24],
          [-18, -26],
          [-19, -38],
        ],
        "c3",
      );
      L(
        [
          [8, -30],
          [17, -31],
          [18, -42],
        ],
        "c3",
      );
      for (let i = 0; i < 6; i++)
        L(
          [
            [-3 + r() * 6, -8 - i * 8],
            [-5 + r() * 10, -10 - i * 8],
          ],
          "hat",
        );
      break;
    case "sunflower":
      L([
        [0, 0],
        [2, -30],
        [0, -50],
      ]);
      leaf(1, -22, -0.4, 14, 5);
      arc(0, -56, 7, 7, 0, Math.PI * 2, "c4");
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        L(
          [
            [Math.cos(a) * 8, -56 + Math.sin(a) * 8],
            [Math.cos(a + 0.15) * 15, -56 + Math.sin(a + 0.15) * 15],
            [Math.cos(a + 0.3) * 8, -56 + Math.sin(a + 0.3) * 8],
          ],
          "col",
        );
      }
      break;
    case "ivy":
      L(
        [
          [-20, 0],
          [-14, -14],
          [-18, -28],
          [-8, -40],
          [-12, -54],
          [2, -60],
        ],
        "c3",
      );
      for (let i = 0; i < 5; i++) leaf(-16 + i * 3, -8 - i * 11, i % 2 ? -0.3 : Math.PI + 0.3, 10, 4);
      break;
    case "tulip":
      L([
        [0, 0],
        [1, -24],
        [0, -44],
      ]);
      leaf(0, -4, -1.2, 26, 5);
      L(
        [
          [-8, -44],
          [-9, -56],
          [-4, -52],
          [0, -60],
          [4, -52],
          [9, -56],
          [8, -44],
          [0, -40],
          [-8, -44],
        ],
        "col",
      );
      break;
    case "bamboo":
      for (const [x, top] of [
        [-8, 58],
        [4, 48],
        [13, 36],
      ] as const) {
        L(
          [
            [x, 0],
            [x + 1, -top],
          ],
          "c3",
        );
        for (let y = 12; y < top; y += 12)
          L(
            [
              [x - 2, -y],
              [x + 3, -y],
            ],
            "c3",
          );
        leaf(x + 1, -top + 4, -0.5 - r() * 0.4, 12, 3);
      }
      break;
    case "mushroom":
      L([
        [-4, 0],
        [-3, -18],
      ]);
      L([
        [4, 0],
        [3, -18],
      ]);
      arc(0, -18, 16, 14, Math.PI, Math.PI * 2, "col");
      L(
        [
          [-16, -18],
          [16, -18],
        ],
        "col",
      );
      for (let i = 0; i < 3; i++) arc(-8 + i * 8, -24 - (i % 2) * 4, 2, 2, 0, Math.PI * 2, "ink", 6);
      break;
    case "succulent":
      for (let i = 0; i < 7; i++) leaf(0, -4, -Math.PI / 2 + (i - 3) * 0.42, 16 + (3 - Math.abs(i - 3)) * 5, 5);
      arc(0, -2, 14, 3, 0, Math.PI, "c4");
      break;
  }
  return S;
}

/** A species' drawing, in its four boil frames: cached, as plants are. */
const speciesCache = new Map<string, Layers[]>();
export function speciesFrames(species: SpeciesName, seed: number): Layers[] {
  const key = `${species}:${seed}`;
  let frames = speciesCache.get(key);
  if (!frames) {
    const strokes = speciesStrokes(species, seed);
    frames = Array.from({ length: FRAMES }, (_, t) => draw(strokes, seed * 31 + t * 7919 + 5, WOBBLE, 1));
    if (speciesCache.size > 64) speciesCache.delete(speciesCache.keys().next().value!);
    speciesCache.set(key, frames);
  }
  return frames;
}
