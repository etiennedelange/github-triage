import { describe, expect, it } from "vite-plus/test";

import { paneWidths, parsePanes } from "./panes";

describe("paneWidths", () => {
  it("sizes the list by the screen until you choose", () => {
    const list = (screen: number) => paneWidths(screen, {}, false).list.width;
    expect([1024, 1400, 2560].map(list)).toEqual([368, 434, 496]);
  });

  it("takes what you chose, within limits", () => {
    expect(paneWidths(1600, { rail: 300, list: 600 }, true)).toMatchObject({ rail: { width: 300 }, list: { width: 600, max: 852 } });
    expect(paneWidths(1600, { rail: 5, list: 5 }, true)).toMatchObject({ rail: { width: 200 }, list: { width: 320 } });
  });

  it("always leaves the open item room", () => {
    for (const [screen, docked] of [
      [1024, false],
      // Docked this narrow when the browser's text is set small: the breakpoint is in rem.
      [1024, true],
      [1280, true],
    ] as const) {
      const { rail, list } = paneWidths(screen, { rail: 9999, list: 9999 }, docked);
      expect(screen - (docked ? rail.width : 0) - list.width).toBeGreaterThanOrEqual(448);
    }
  });
});

describe("parsePanes", () => {
  it("drops what isn't a width", () => {
    expect(parsePanes({ rail: 300, list: "wide" })).toEqual({ rail: 300, list: undefined });
    expect(parsePanes(null)).toEqual({ rail: undefined, list: undefined });
  });
});
