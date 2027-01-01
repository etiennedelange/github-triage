import { describe, expect, it } from "vite-plus/test";

import { dataDir, readOptions } from "../../local/cli.mjs";

describe("the local version's launcher", () => {
  it("keeps each account's data in a folder of its own, where the system wants it", () => {
    const at = (platform: string, env = {}) => dataDir(42, { platform, env, home: "/me" }).replaceAll("\\", "/");
    expect(at("linux")).toBe("/me/.local/share/github-triage/42");
    expect(at("linux", { XDG_DATA_HOME: "/data" })).toBe("/data/github-triage/42");
    expect(at("darwin")).toBe("/me/Library/Application Support/github-triage/42");
    expect(at("win32", { LOCALAPPDATA: "/local" })).toBe("/local/github-triage/42");
  });

  it("reads its options, and refuses what it doesn't know", () => {
    expect(readOptions([])).toMatchObject({ port: 4733, open: true, demo: false });
    expect(readOptions(["--demo", "--no-open", "--port", "8080", "--orgs", "acme"])).toMatchObject({
      port: 8080,
      open: false,
      demo: true,
      orgs: "acme",
    });
    expect(() => readOptions(["--port", "x"])).toThrow("isn't a port");
    expect(() => readOptions(["--nope"])).toThrow("--help");
  });
});
