// The large health tree in motion: it sways, lets go of a leaf now and then, and when the score moves its
// leaves fall or grow back one by one. No drawing and no clock of its own, for the tests.

import { GROUND, growTree, type Leaf, type LeafTone, type Tree } from "./tree";

export type Tone = LeafTone | "bloom";
/** `flat`: how much of its face shows as it tumbles, from 0 to 1. */
export type Falling = { x: number; y: number; angle: number; size: number; tone: Tone; shade: 0 | 1; flat: number; fade: number };
/** What a leaf on the tree looks like now, by its place in `Tree.leaves`. `was`: the tone it's turning from, `turned` of the way. */
type Growing = { size: number; tone: LeafTone; was: LeafTone; turned: number; wait: number; drops: boolean; cheer: number };
type Faller = Falling & {
  speed: number;
  phase: number;
  pace: number;
  drift: number;
  ground: number;
  lie: number;
  down: number;
  stay: number;
};

export type TreeMotion = {
  /** Where the limbs and leaves are at the score shown, which follows the real one. */
  tree: () => Tree;
  leaves: readonly Growing[];
  fallen: readonly Growing[];
  falling: readonly Falling[];
  /** The wind: how far a point on the tree is moved by it, and how far a leaf turns. */
  sway: (x: number, y: number) => [dx: number, dy: number];
  flutter: (i: number) => number;
  set: (score: number) => void;
  step: (seconds: number) => void;
  /** Straight to how it ends up, without the wind: for reduced motion. */
  settle: () => void;
};

/** Leaves in the air or just landed. Running the mouse along the chart sheds and regrows the tree many times over. */
const MOST_FALLING = 140;
/** Even a change too small to thin the crown shows: this many leaves go, or perk up. */
const AT_LEAST = 5;

const toward = (from: number, to: number, rate: number, dt: number) => {
  const next = from + (to - from) * (1 - Math.exp(-rate * dt));
  return Math.abs(to - next) < 0.01 ? to : next;
};

export function treeMotion(score: number, random: () => number = Math.random): TreeMotion {
  const between = (a: number, b: number) => a + random() * (b - a);
  let goal = growTree(score);
  let goalScore = score;
  let shownScore = score;
  let shown = goal;
  let time = 0;
  /** A change in score stirs the air for a few seconds. */
  let gust = 0;
  let nextFall = between(0.8, 2);

  const asGrown = ({ size, tone }: Leaf): Growing => ({ size, tone, was: tone, turned: 1, wait: 0, drops: false, cheer: 0 });
  const leaves = goal.leaves.map(asGrown);
  const fallen = goal.fallen.map(asGrown);
  let falling: Faller[] = [];

  function letGo(from: { x: number; y: number; angle: number; size: number; tone: Tone; shade: 0 | 1 }) {
    falling.push({
      ...from,
      flat: 1,
      fade: 1,
      speed: 4,
      phase: between(0, Math.PI * 2),
      pace: between(1.7, 2.6),
      drift: between(-7, 9),
      ground: GROUND + between(1, 12),
      lie: between(-0.35, 0.35) + (random() > 0.5 ? Math.PI : 0),
      down: 0,
      stay: between(5, 10),
    });
    if (falling.length > MOST_FALLING) falling = falling.toSorted((a, b) => a.down - b.down).slice(0, MOST_FALLING);
  }

  /** Any of the leaves that are out and doing nothing. */
  function pick(n: number): Growing[] {
    const out = leaves.filter((l) => l.size > 4 && l.wait <= 0 && !l.drops);
    return Array.from({ length: Math.min(n, out.length) }, () => out.splice(Math.floor(random() * out.length), 1)[0]);
  }

  function changeOverTime(now: Growing, next: Leaf, wait: number) {
    now.wait = wait;
    if (now.tone === next.tone) return;
    // The colour halfway through turning isn't kept: it turns from the nearer one.
    now.was = now.turned > 0.5 ? now.tone : now.was;
    now.tone = next.tone;
    now.turned = 0;
  }

  function set(to: number) {
    if (to === goalScore) return;
    const fell = to < goalScore;
    goalScore = to;
    goal = growTree(to);
    gust = 1;
    let moved = 0;
    leaves.forEach((leaf, i) => {
      const next = goal.leaves[i];
      leaf.drops = leaf.size > 3 && next.size < leaf.size * 0.5;
      if (leaf.drops || (next.size > 3 && leaf.size < next.size * 0.5)) moved++;
      changeOverTime(leaf, next, leaf.drops ? between(0, 2.2) : between(0, 1.4));
    });
    // They're on the ground once the ones from the tree have had time to land.
    fallen.forEach((leaf, i) => changeOverTime(leaf, goal.fallen[i], fell ? between(3, 6) : between(0, 2)));
    if (moved >= AT_LEAST) return;
    for (const leaf of leaves
      .filter((l) => l.size > 4 && !l.drops)
      .toSorted(() => random() - 0.5)
      .slice(0, AT_LEAST - moved)) {
      if (fell) leaf.drops = true;
      else leaf.cheer = 1;
    }
  }

  function ambient() {
    const petals = shown.blooms.filter((b) => b.r > 2);
    const [leaf] = pick(1);
    if (petals.length && random() < 0.4) {
      const { x, y } = petals[Math.floor(random() * petals.length)];
      letGo({ x, y, angle: between(0, Math.PI), size: 5, tone: "bloom", shade: 0 });
    } else if (leaf) leaf.drops = true;
    // Bare: one from somewhere else blows past.
    else {
      letGo({ x: -20, y: between(120, 240), angle: 0, size: between(9, 12), tone: "crimson", shade: random() < 0.5 ? 1 : 0 });
      falling.at(-1)!.drift = between(45, 70);
    }
  }

  function step(dt: number) {
    time += dt;
    gust = toward(gust, 0, 0.45, dt);
    if (shownScore !== goalScore) {
      shownScore = toward(shownScore, goalScore, 1.5, dt);
      shown = growTree(shownScore);
    }

    nextFall -= dt;
    if (nextFall <= 0) {
      ambient();
      nextFall = between(1.8, 4.5);
    }

    const age = (leaf: Growing, size: number, onDrop?: () => void) => {
      leaf.cheer = toward(leaf.cheer, 0, 1.6, dt);
      leaf.wait -= dt;
      if (leaf.wait > 0) return;
      if (leaf.drops) {
        onDrop?.();
        Object.assign(leaf, { size: 0, drops: false, turned: 1, was: leaf.tone, wait: size > 0 ? between(2, 5) : 0 });
        return;
      }
      leaf.turned = Math.min(1, leaf.turned + dt / 0.9);
      leaf.size = toward(leaf.size, size, 1.9, dt);
    };
    leaves.forEach((leaf, i) =>
      age(leaf, goal.leaves[i].size, () => {
        const at = shown.leaves[i];
        const [dx, dy] = sway(at.x, at.y);
        // Still in its old colour if it goes before it has turned.
        letGo({ ...at, x: at.x + dx, y: at.y + dy, size: leaf.size, tone: leaf.turned < 0.5 ? leaf.was : leaf.tone });
      }),
    );
    fallen.forEach((leaf, i) => age(leaf, goal.fallen[i].size));

    for (const leaf of falling) {
      if (leaf.y < leaf.ground) {
        leaf.phase += leaf.pace * dt;
        const swing = Math.sin(leaf.phase);
        leaf.speed = toward(leaf.speed, 44, 1.1, dt);
        // From side to side, slowest at the ends of each swing, as a leaf falls.
        leaf.x += (Math.cos(leaf.phase) * 34 + leaf.drift + gust * 14) * dt;
        leaf.y = Math.min(leaf.ground, leaf.y + leaf.speed * (0.55 + 0.6 * Math.cos(leaf.phase) ** 2) * dt);
        leaf.angle += (swing * 1.5 + leaf.drift * 0.05) * dt;
        leaf.flat = 0.35 + 0.65 * Math.abs(Math.cos(leaf.phase * 0.6));
      } else {
        leaf.down += dt;
        const turns = Math.round((leaf.angle - leaf.lie) / (Math.PI * 2)) * Math.PI * 2;
        leaf.angle = toward(leaf.angle, leaf.lie + turns, 5, dt);
        leaf.flat = toward(leaf.flat, 0.8, 5, dt);
        leaf.fade = Math.min(1, Math.max(0, (leaf.stay - leaf.down) / 2));
      }
    }
    falling = falling.filter((l) => l.fade > 0 && l.x < 460);
  }

  function sway(x: number, y: number): [number, number] {
    const height = Math.max(0, (GROUND - y) / 340) ** 1.5;
    const wind = Math.sin(time * 0.62) * 0.6 + Math.sin(time * 0.27 + 1.3) * 0.4;
    return [
      height * (wind * (6 + gust * 9) + Math.sin(time * 1.7 + x * 0.021 + y * 0.013) * (1.5 + gust * 2)),
      height * Math.sin(time * 1.2 + x * 0.03) * 0.9,
    ];
  }

  return {
    tree: () => shown,
    leaves,
    fallen,
    get falling() {
      return falling;
    },
    sway: (x, y) => (time ? sway(x, y) : [0, 0]),
    flutter: (i) => (time ? Math.sin(time * (1.5 + (i % 7) * 0.19) + i) * (0.09 + gust * 0.16) : 0),
    set,
    step,
    settle() {
      time = 0;
      gust = 0;
      shownScore = goalScore;
      shown = goal;
      falling = [];
      leaves.forEach((leaf, i) => Object.assign(leaf, asGrown(goal.leaves[i])));
      fallen.forEach((leaf, i) => Object.assign(leaf, asGrown(goal.fallen[i])));
    },
  };
}
