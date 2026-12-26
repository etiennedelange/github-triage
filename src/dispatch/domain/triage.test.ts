import { describe, expect, it } from "vite-plus/test";

import { demoData, quietData } from "../demo/data";
import { buildItems, inboxItems, isReady, leadStory, placement, repoHealth, scoped, signals } from "./triage";

const now = Date.parse("2026-12-26T12:00:00Z");
const data = demoData(now);
const items = buildItems(data, {}, now);

describe("priority", () => {
  it("puts critical alerts first, then what blocks you, then reviews", () => {
    expect(items.slice(0, 2).map((i) => i.reason)).toEqual(["Critical security alert", "Critical security alert"]);
    const order = items.map((i) => i.id);
    expect(order.indexOf("acme/storefront#88")).toBeLessThan(order.indexOf("oss-lab/parser#412"));
    expect(order.indexOf("oss-lab/parser#412")).toBeLessThan(order.indexOf("acme/api#229"));
    expect(items.map((i) => i.rank)).toEqual(items.map((i) => i.rank).toSorted((a, b) => a - b));
  });
  it("gives every item a reason in words", () => {
    for (const i of items) expect(i.reason).toBeTruthy();
    expect(items.find((i) => i.id === "acme/api#190")?.reason).toBe("Conflicts with main, untouched for 21 days");
  });
  it("never calls a pull request ready while its checks run", () => {
    expect(items.filter(isReady).map((i) => i.id)).toEqual(["acme/api#229"]);
  });
  it("lifts pinned items to the top", () => {
    expect(buildItems(data, { "acme/api#236": { pinned: true } }, now)[0].id).toBe("acme/api#236");
  });
});

describe("inbox views", () => {
  it("matches the briefing's numbers", () => {
    const count = (view: Parameters<typeof inboxItems>[1]) => inboxItems(items, view, {}, now).length;
    expect([count("reviews"), count("changes"), count("ready"), count("failing"), count("security")]).toEqual([4, 2, 1, 2, 6]);
  });
  it("moves marked items out, and snoozed ones back when time's up", () => {
    const marks = { "acme/api#229": { snoozedUntil: now + 1000 }, "acme/api#233": { dismissed: true } };
    expect(inboxItems(items, "ready", marks, now)).toEqual([]);
    expect(inboxItems(items, "snoozed", marks, now)).toHaveLength(1);
    expect(inboxItems(items, "done", marks, now)).toHaveLength(1);
    expect(placement("acme/api#229", marks, now + 2000)).toBe("active");
  });
});

describe("lead story", () => {
  it("leads with critical alerts, then falls through as they clear", () => {
    expect(leadStory(items, true).headline).toBe("Two critical security alerts need your attention.");
    const calm = items.filter((i) => i.kind !== "alert");
    expect(leadStory(calm, true).headline).toBe("Three of your pull requests can’t move forward.");
  });
  it("never claims an all-clear when alerts weren't checked", () => {
    expect(leadStory([], true).headline).toBe("Nothing is waiting on you.");
    expect(leadStory([], false).body).toContain("couldn’t be checked");
  });
});

describe("repositories", () => {
  it("explains health", () => {
    expect(repoHealth("acme/api", data, items)).toMatchObject({ label: "Attention" });
    expect(repoHealth("acme/design-system", data, items)).toMatchObject({ label: "Watch" });
    expect(repoHealth("oss-lab/parser", data, items)).toMatchObject({ label: "Healthy" });
    expect(repoHealth("oss-lab/parser", { ...data, alerts: null }, items)).toMatchObject({ label: "Not checked" });
  });
  it("scopes everything to the chosen repositories", () => {
    const one = scoped(data, ["acme/api"]);
    expect(new Set(buildItems(one, {}, now).map((i) => i.repo))).toEqual(new Set(["acme/api"]));
    expect(scoped(data, [])).toBe(data);
  });
  it("lists stars after work", () => {
    const kinds = signals(data.activity).map((e) => e.kind);
    expect(kinds.lastIndexOf("push")).toBeLessThan(kinds.indexOf("star"));
    expect(signals(quietData(now).activity)).toEqual([]);
  });
});
