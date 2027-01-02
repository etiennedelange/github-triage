import { describe, expect, it } from "vite-plus/test";

import { EDGE, placeCard, spotlight } from "./tour";

const screen = { width: 1440, height: 900 };
const card = { width: 340, height: 200 };

describe("the tour's card", () => {
  it("is in the middle without anything to point at", () => {
    expect(placeCard(undefined, card, screen)).toEqual({ left: 550, top: 350 });
  });

  it("stands beside a pane", () => {
    expect(placeCard({ left: 0, top: 56, width: 480, height: 844 }, card, screen)).toEqual({ left: 494, top: 56 });
  });

  it("goes under something wide and low", () => {
    expect(placeCard({ left: 500, top: 12, width: 440, height: 32 }, card, screen)).toEqual({ left: 550, top: 58 });
  });

  it("stays on the screen, whatever it points at", () => {
    const phone = { width: 375, height: 667 };
    const targets = [
      { left: 0, top: 0, width: 375, height: 667 },
      { left: 340, top: 10, width: 30, height: 30 },
      { left: 10, top: 620, width: 340, height: 40 },
    ];
    for (const target of targets) {
      const { left, top } = placeCard(target, card, phone);
      expect(left).toBeGreaterThanOrEqual(EDGE);
      expect(top).toBeGreaterThanOrEqual(EDGE);
      expect(left + card.width).toBeLessThanOrEqual(phone.width - EDGE);
      expect(top + card.height).toBeLessThanOrEqual(phone.height - EDGE);
    }
  });

  it("keeps the lit part on the screen", () => {
    expect(spotlight({ left: 0, top: 56, width: 480, height: 844 }, screen)).toEqual({ left: 3, top: 50, width: 483, height: 847 });
  });
});
