import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { fetchOpenPrs, fetchRecentlyUpdated, fetchSubjects, fetchTeams } from "@/edge/refetch";

import { fetchSnapshot } from "./activity";
import { fetchBranches } from "./branches";
import { fetchIssueDetail, fetchPrDetail } from "./detail";
import { fetchInbox, fetchViewerLogin } from "./inbox";

const auth = { token: "t", api: "http://github.test" };
const sent: string[] = [];

beforeEach(() => {
  sent.length = 0;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    if (!init?.body) return Response.json([]); // a REST read beside the query
    sent.push((JSON.parse(init?.body as string) as { query: string }).query);
    // Enough for fetchBranches to go on to its second query.
    const viewer = { repositories: { nodes: [{ id: "1", nameWithOwner: "me/app" }] } };
    return Response.json({ data: { viewer } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// GraphQL refuses the whole query over a fragment that's defined but not used, or the reverse,
// and a refetch that always fails only shows up as live updates that never arrive.
it.each([
  ["Subjects", () => fetchSubjects(auth, ["me/app#1"])],
  ["OpenPrs", () => fetchOpenPrs(auth, "me/app")],
  ["RecentlyUpdated", () => fetchRecentlyUpdated(auth, "2026-01-01T00:00:00Z")],
  ["Teams", () => fetchTeams(auth, "me")],
  ["Inbox", () => fetchInbox(auth, ["me"])],
  ["Viewer", () => fetchViewerLogin(auth)],
  ["Branch", () => fetchBranches(auth, ["me"], 5)],
  ["PrDetail", () => fetchPrDetail(auth, "me/app", 1)],
  ["IssueDetail", () => fetchIssueDetail(auth, "me/app", 1)],
  ["Activity", () => fetchSnapshot(auth)],
])("%s uses every fragment it defines", async (name, run) => {
  await Promise.resolve(run()).catch(() => {}); // the empty answer may not parse; only the query matters
  expect(sent.length).toBeGreaterThan(0);
  for (const query of sent) {
    expect(query).toContain(`query ${name}`);
    const defined = [...query.matchAll(/^\s*fragment (\w+) on/gm)].map((m) => m[1]);
    const used = new Set([...query.matchAll(/\.\.\.\s*(?!on\b)(\w+)/g)].map((m) => m[1]));
    expect([...used].sort()).toEqual(defined.sort());
  }
});
