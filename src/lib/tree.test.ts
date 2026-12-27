import { describe, expect, it } from "vite-plus/test";

import { growSmallTree, growTree, logoSvg, type SmallTree, type Tree } from "./tree";

const leaves = (t: Tree) => (Object.values(t.leaf).flat().join("").match(/M/g) ?? []).length;

describe("the health tree", () => {
  it("grows the same tree every time, with more leaves the better it's doing", () => {
    expect(growTree(61)).toEqual(growTree(61));
    const counts = [0, 25, 50, 75, 100].map((s) => leaves(growTree(s)));
    expect(counts).toEqual(counts.toSorted((a, b) => a - b));
    expect(leaves(growTree(0))).toBe(0);
  });

  it("draws at any score, and blossoms only at the top", () => {
    for (let v = 0; v <= 100; v += 0.5) expect(JSON.stringify(growTree(v))).not.toContain("NaN");
    expect(growTree(100).bloom).not.toBe("");
    expect(growTree(95).bloom).toBe("");
  });

  it("is in the rating's colour", () => {
    const { leaf } = growTree(60);
    expect(leaf.emerald.join("")).toBe("");
    expect(leaf.amber.join("").length).toBeGreaterThan(leaf.crimson.join("").length);
  });
});

describe("the small tree", () => {
  const count = (t: SmallTree) => (t.leaf.join("").match(/M/g) ?? []).length;

  it("thins out with every rating down, to bare", () => {
    const counts = [95, 78, 60, 38, 5].map((s) => count(growSmallTree(s)));
    expect(new Set(counts).size).toBe(5);
    expect(counts).toEqual(counts.toSorted((a, b) => b - a));
    expect(counts.at(-1)).toBe(0);
  });

  it("stays in its box at any score", () => {
    for (let v = 0; v <= 100; v += 0.5) {
      const { wood, leaf } = growSmallTree(v);
      const points = [...wood, ...leaf].join("").match(/-?\d+\.\d/g) ?? [];
      // Some are control points, which a curve only goes halfway to: 425 stays above 410.
      points.forEach((n, i) => {
        expect(+n).toBeGreaterThan(-30);
        expect(+n).toBeLessThan(i % 2 ? 425 : 430);
      });
    }
  });

  it("has no leaves until everything is checked", () => {
    expect(count(growSmallTree(undefined))).toBe(0);
  });

  it("makes a tab icon in the rating's colour at any score", () => {
    for (let v = 0; v <= 100; v++) expect(logoSvg(v)).not.toMatch(/NaN|undefined/);
    expect(logoSvg(95)).toContain("#4ec583");
    expect(logoSvg(60)).toContain("#eaa94a");
    expect(logoSvg(20)).toContain("#ff7b75");
  });
});
