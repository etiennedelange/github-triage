import { describe, expect, it } from "vite-plus/test";

import { growTree } from "./tree";
import { treeMotion, type TreeMotion } from "./tree-motion";

/** The same "luck" every run. */
const dice =
  (seed = 1) =>
  () =>
    (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (m: TreeMotion, seconds: number, each?: () => void) => {
  for (let t = 0; t < seconds; t += 1 / 30) {
    m.step(1 / 30);
    each?.();
  }
};
const out = (m: TreeMotion) => m.leaves.filter((l) => l.size > 1).length;

describe("the health tree in motion", () => {
  it("drops a leaf now and then, which reaches the ground, goes, and grows back", () => {
    const m = treeMotion(80, dice());
    const [full, landed, seen] = [out(m), new Set<object>(), new Set<object>()];
    run(m, 60, () =>
      m.falling.forEach((l) => {
        seen.add(l);
        if (l.y > 366) landed.add(l);
      }),
    );
    expect(seen.size).toBeGreaterThan(10);
    expect(seen.size).toBeLessThan(40);
    expect(landed.size).toBeGreaterThan(seen.size / 2);
    expect(full - out(m)).toBeLessThan(6);
  });

  it("sheds what a worse score takes, and grows it back with a better one", () => {
    const m = treeMotion(90, dice());
    m.set(55);
    let most = 0;
    run(m, 4, () => (most = Math.max(most, m.falling.length)));
    expect(most).toBeGreaterThan(50);
    run(m, 20);
    const shed = growTree(55).leaves.filter((l) => l.size > 1).length;
    expect(Math.abs(out(m) - shed)).toBeLessThan(6);
    m.set(90);
    run(m, 20);
    expect(Math.abs(out(m) - growTree(90).leaves.filter((l) => l.size > 1).length)).toBeLessThan(6);
  });

  it("shows even the smallest drop", () => {
    const m = treeMotion(80, dice());
    m.set(79.9);
    run(m, 2.5);
    expect(m.falling.length).toBeGreaterThanOrEqual(5);
  });

  it("stays bounded when the score jumps about", () => {
    const m = treeMotion(95, dice());
    for (let i = 0; i < 40; i++) {
      m.set(i % 2 ? 95 : 20);
      run(m, 1);
      expect(m.falling.length).toBeLessThanOrEqual(140);
    }
  });

  it("goes straight to the end, without wind, for reduced motion", () => {
    const m = treeMotion(90, dice());
    m.set(40);
    m.settle();
    expect(m.leaves.map((l) => l.size)).toEqual(growTree(40).leaves.map((l) => l.size));
    expect(m.falling).toEqual([]);
    expect(m.sway(200, 50)).toEqual([0, 0]);
  });
});
