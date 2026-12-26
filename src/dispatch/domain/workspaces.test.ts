import { describe, expect, it } from "vite-plus/test";

import {
  activeWorkspace,
  addWorkspace,
  changePanel,
  initial,
  movePanel,
  parseWorkspaces,
  removeWorkspace,
  renameWorkspace,
  resetWorkspace,
  togglePanel,
} from "./workspaces";

const kinds = (s: typeof initial) => activeWorkspace(s).panels.map((p) => p.kind);

describe("workspaces", () => {
  it("moves panels and stays in range", () => {
    expect(kinds(movePanel(initial, "pulse", 0)).slice(0, 2)).toEqual(["pulse", "queue"]);
    expect(kinds(movePanel(initial, "queue", 99)).at(-1)).toBe("queue");
    expect(kinds(movePanel(initial, "builds", 0))).toEqual(kinds(initial));
  });
  it("hides, restores and resets panels", () => {
    const hidden = togglePanel(initial, "queue");
    expect(kinds(hidden)).not.toContain("queue");
    expect(kinds(togglePanel(hidden, "queue")).at(-1)).toBe("queue");
    expect(kinds(resetWorkspace(hidden, "triage"))).toEqual(kinds(initial));
  });
  it("leaves the other workspaces alone", () => {
    expect(changePanel(initial, "queue", { width: 6 }).all.slice(1)).toEqual(initial.all.slice(1));
  });
  it("keeps names unique and always one workspace", () => {
    const two = addWorkspace(initial, "x", "Triage", []);
    expect(activeWorkspace(two).name).toBe("Triage 2");
    expect(activeWorkspace(renameWorkspace(two, "x", " ")).name).toBe("Untitled");
    const last = two.all.reduce((s, w) => removeWorkspace(s, w.id), two);
    expect(last.all).toHaveLength(1);
  });
  it("rejects a broken save, and repairs a missing active workspace", () => {
    expect(() => parseWorkspaces({ active: "triage", all: [{ id: "triage" }] })).toThrow();
    expect(parseWorkspaces({ ...initial, active: "gone" }).active).toBe("triage");
  });
});
