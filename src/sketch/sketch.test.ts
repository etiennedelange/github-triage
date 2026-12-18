import { describe, expect, it } from "vite-plus/test";

import { draw, morph } from "./engine";
import { PLANT_KINDS, plantFrames, plantMorph, plantStrokes, seedOf, SPECIES, speciesFrames } from "./plants";

describe("sketch engine", () => {
  it("draws the same paths from the same seed", () => {
    const s = plantStrokes("bud", 7);
    expect(draw(s, 3, 1.3, 1)).toEqual(draw(s, 3, 1.3, 1));
    expect(draw(s, 3, 1.3, 1).ink).not.toEqual(draw(s, 4, 1.3, 1).ink);
  });

  it("morphs from one plant to another and lands exactly on each end", () => {
    const a = plantStrokes("wilt", 5);
    const b = plantStrokes("stem", 5);
    expect(morph(a, b, 0)).toEqual(a);
    expect(morph(a, b, 1)).toEqual(b);
    const mid = morph(a, b, 0.5);
    expect(mid.length).toBeGreaterThan(0);
    // The remembered pairing gives the same drawing as a fresh one.
    expect(morph(a, b, 0.5)).toEqual(mid);
  });
});

describe("plants", () => {
  it("draws every kind, with no empty strokes", () => {
    for (const kind of PLANT_KINDS) {
      const s = plantStrokes(kind, 1);
      expect(s.length, kind).toBeGreaterThan(0);
      for (const stroke of s) expect(stroke.p.length, kind).toBeGreaterThanOrEqual(2);
    }
  });

  it("puts colour only on the plants that mean something", () => {
    const coloured = PLANT_KINDS.filter((k) => plantStrokes(k, 1).some((s) => s.k === "col"));
    expect(coloured.toSorted()).toEqual(["beetle", "beetlehigh", "bud", "fruit", "stake", "vines", "weedmine", "wilt"]);
  });

  it("grows taller with size", () => {
    const top = (size: number) => Math.min(...plantStrokes("stem", 3, size).flatMap((s) => s.p.map((p) => p[1])));
    expect(top(1)).toBeLessThan(top(0));
  });

  it("caches four frames per plant", () => {
    const f = plantFrames("fruit", 9, 0.3);
    expect(f).toHaveLength(4);
    expect(plantFrames("fruit", 9, 0.3)).toBe(f);
  });

  it("seeds from a URL the same way every time", () => {
    expect(seedOf("https://github.com/a/b/pull/1")).toBe(seedOf("https://github.com/a/b/pull/1"));
    expect(seedOf("https://github.com/a/b/pull/1")).not.toBe(seedOf("https://github.com/a/b/pull/2"));
  });

  it("morphs a plant from one look into the next, ending exactly on the new drawing", () => {
    const end = plantMorph({ kind: "bud", size: 0.4 }, { kind: "fruit", size: 0.43 }, 7, 1, 2);
    // Sizes snap as plantFrames' do, so the morph ends on the plant's own drawing, with no pop.
    expect(end).toEqual(plantFrames("fruit", 7, 0.43)[2]);
    const start = plantMorph({ kind: "bud", size: 0.4 }, { kind: "fruit", size: 0.4 }, 7, 0, 2);
    expect(start).toEqual(plantFrames("bud", 7, 0.4)[2]);
    const mid = plantMorph({ kind: "bud", size: 0.4 }, { kind: "fruit", size: 0.4 }, 7, 0.5, 2);
    expect(mid).not.toEqual(start);
    expect(mid).not.toEqual(end);
  });

  it("sprouts every kind of plant from a seedling without a hitch", () => {
    for (const kind of PLANT_KINDS)
      for (const t of [0, 0.3, 0.7, 1]) {
        const d = plantMorph(null, { kind, size: 0.5 }, 3, t, 0);
        expect(Object.values(d).join("")).not.toMatch(/NaN|undefined/);
      }
  });

  it("draws every species a bed can be", () => {
    for (const species of SPECIES) {
      const [d] = speciesFrames(species, 5);
      expect(Object.values(d!).join("")).toMatch(/^[^N]*$/);
      expect(Object.values(d!).join("").length).toBeGreaterThan(50);
    }
  });
});
