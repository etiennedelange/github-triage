import { describe, expect, it } from "vite-plus/test";

import { botKind } from "./bots";

describe("botKind", () => {
  it.each([
    ["claude[bot]", "ai"],
    ["coderabbitai[bot]", "ai"],
    ["socket-security[bot]", "security"],
    ["dependabot[bot]", "dependencies"],
    ["cloudflare-workers-and-pages[bot]", "deploy"],
    ["codecov-commenter", "coverage"],
    ["github-actions[bot]", "ci"],
    ["my-own-helper[bot]", "other"],
  ])("%s is %s", (login, kind) => expect(botKind(login)).toBe(kind));
});
