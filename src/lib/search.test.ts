import { describe, expect, it } from "vite-plus/test";

import { search } from "./search";

const entry = (title: string, detail = "", repo = "o/app") => ({ id: title, title, detail, repo });
const titles = (query: string, limit?: number) =>
  search(
    [entry("Broken cart total", "#12 riley"), entry("Recart helper"), entry("Cart drawer", "", "o/shop"), entry("Docs")],
    query,
    limit,
  ).map((e) => e.title);

describe("search", () => {
  it("needs every word, wherever it is", () => {
    expect(titles("riley cart")).toEqual(["Broken cart total"]);
    expect(titles("#12")).toEqual(["Broken cart total"]);
    expect(titles("shop")).toEqual(["Cart drawer"]);
    expect(titles("cart nope")).toEqual([]);
  });

  it("puts matches at the start of a word first", () => {
    expect(titles("CART")).toEqual(["Broken cart total", "Cart drawer", "Recart helper"]);
  });

  it("starts with the first entries before you type", () => {
    expect(titles("  ", 2)).toEqual(["Broken cart total", "Recart helper"]);
  });
});
