import { describe, expect, it } from "vite-plus/test";

import { rating } from "./score";
import { GLYPHS, growTree, stageOf, type Tree } from "./tree";

const leaves = (t: Tree) => (Object.values(t.leaf).flat().join("").match(/M/g) ?? []).length;

describe("the health tree", () => {
  it("has a glyph in the rating's colour for every score", () => {
    for (let v = 0; v <= 100; v++) expect(GLYPHS[stageOf(v)].tone).toBe(rating(v).tone);
    expect(stageOf(undefined)).toBe("unknown");
  });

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
