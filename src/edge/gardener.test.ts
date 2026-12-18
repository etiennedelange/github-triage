import { describe, expect, it, vi } from "vite-plus/test";

import { bodyTail } from "@/lib/github/garden";
import type { Inbox } from "@/lib/github/inbox";

import {
  canTend,
  checkWeed,
  claudeAsker,
  COOLDOWN_MS,
  EMPTY_NOTES,
  fence,
  gardenView,
  localDay,
  MODELS,
  safeTimeZone,
  tendGarden,
  type Ask,
  type GardenGitHub,
  type TendInput,
  wiltAnswer,
} from "./gardener";

const pr = (n: number, checks = "failing") => ({
  kind: "pr",
  number: n,
  title: `PR ${n}`,
  url: `https://github.com/me/app/pull/${n}`,
  repo: "me/app",
  updatedAt: "2026-12-17T00:00:00Z",
  createdAt: "2026-12-16T00:00:00Z",
  labels: [],
  checks,
  review: null,
  conflicting: false,
});
const issue = (n: number, updatedAt = "2026-12-17T00:00:00Z") => ({
  kind: "issue",
  number: n,
  title: `Issue ${n}`,
  url: `https://github.com/me/app/issues/${n}`,
  repo: "me/app",
  updatedAt,
  createdAt: "2026-12-16T00:00:00Z",
  labels: [{ name: "bug", color: "f00" }],
});
const section = (items: unknown[]) => ({ total: items.length, items });

function inbox(o: { mine?: unknown[]; untriaged?: unknown[] } = {}): Inbox {
  return {
    viewer: { login: "me", avatarUrl: "" },
    review: section([]),
    mine: section(o.mine ?? []),
    incoming: section([]),
    assigned: section([]),
    untriaged: section(o.untriaged ?? []),
    queries: {},
    fetchedAt: "2026-12-17T00:00:00Z",
  } as unknown as Inbox;
}

const github = (sha = "abc"): GardenGitHub => ({
  repo: async (name) => ({ name, description: "A thing", language: "TypeScript", topics: [], readme: "# app", readmeSha: "r1" }),
  headSha: async () => sha,
  failingLog: async () => ({ sha, job: "lint", text: "error: unused import in hub.ts" }),
  labels: async () => ["bug", "docs"],
});

/** An `ask` that answers every question with a valid answer, and counts. */
function fakeAsk() {
  const asked: string[] = [];
  const ask: Ask = async (q) => {
    asked.push(q.model);
    const answers: Record<string, unknown> = {
      wilt: { line: "lint: unused import in hub.ts" },
      walk: { note: "Two reviews waiting. Fix the lint first." },
      species: { species: "fern", detail: "quiet and steady" },
      weed: { kind: "label", label: "bug", duplicateOf: null, why: "a crash" },
    };
    const kind = q.prompt.includes("failing job")
      ? "wilt"
      : q.prompt.includes('"date"')
        ? "walk"
        : q.prompt.includes("README")
          ? "species"
          : "weed";
    return q.schema.parse(answers[kind]);
  };
  return { ask, asked };
}

// 2026-12-18 08:00 in Johannesburg (UTC+2): after the walk hour.
const MORNING = Date.parse("2026-12-18T06:00:00Z");

const input = (o: Partial<TendInput>): TendInput => ({
  notes: EMPTY_NOTES,
  inbox: inbox(),
  alerts: [],
  activity: [],
  ask: fakeAsk().ask,
  github: github(),
  now: MORNING,
  timeZone: "Africa/Johannesburg",
  budget: 10,
  ...o,
});

describe("tending the garden", () => {
  it("asks each question once, and again only when its subject changes", async () => {
    const { ask, asked } = fakeAsk();
    const first = await tendGarden(input({ ask, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }));
    expect(first.asked).toBe(4); // why it wilts, the walk, the species, the weeding
    expect(gardenView(first.notes, true, true, "2026-12-18")).toEqual({
      enabled: true,
      available: true,
      species: { "me/app": { species: "fern", detail: "quiet and steady" } },
      wilt: { "https://github.com/me/app/pull/1": "lint: unused import in hub.ts" },
      weed: { "https://github.com/me/app/issues/2": { kind: "label", label: "bug", duplicateOf: null, why: "a crash" } },
      walk: { day: "2026-12-18", note: "Two reviews waiting. Fix the lint first." },
    });

    // The same garden again: nothing is asked.
    const again = await tendGarden(input({ ask, notes: first.notes, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }));
    expect(again.asked).toBe(0);

    // A new failing commit and an edited issue: just those two.
    const changed = await tendGarden(
      input({
        ask,
        notes: first.notes,
        github: github("def"),
        inbox: inbox({ mine: [pr(1)], untriaged: [{ ...issue(2), title: "Crash on save, again" }] }),
      }),
    );
    expect(changed.asked).toBe(2);
    expect(asked).toEqual([MODELS.haiku, MODELS.sonnet, MODELS.sonnet, MODELS.haiku, MODELS.haiku, MODELS.haiku]);
  });

  it("stores a dropped answer too, so a bad answer isn't asked for again", async () => {
    const ask: Ask = async () => null;
    const first = await tendGarden(input({ ask, inbox: inbox({ mine: [pr(1)] }) }));
    expect(first.notes.wilt["https://github.com/me/app/pull/1"]).toEqual({ sha: "abc", answer: null });
    expect(gardenView(first.notes, true, true).wilt).toEqual({});
    expect((await tendGarden(input({ ask, notes: first.notes, inbox: inbox({ mine: [pr(1)] }) }))).asked).toBe(0);
  });

  it("keeps to its budget, most useful first, and forgets items that left", async () => {
    const { ask } = fakeAsk();
    const some = await tendGarden(input({ ask, budget: 1, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }));
    expect(some.asked).toBe(1);
    expect(Object.keys(some.notes.wilt)).toEqual(["https://github.com/me/app/pull/1"]);
    const later = await tendGarden(input({ ask, budget: 0, notes: some.notes, inbox: inbox() }));
    expect(later.notes.wilt).toEqual({});
  });

  it("takes the morning walk once a day, after six in the owner's time zone", async () => {
    const { ask } = fakeAsk();
    const early = await tendGarden(input({ ask, now: Date.parse("2026-12-18T03:00:00Z") })); // 05:00 local
    expect(early.notes.walk).toBeNull();
    const walked = await tendGarden(input({ ask }));
    expect(walked.notes.walk?.day).toBe("2026-12-18");
    expect((await tendGarden(input({ ask, notes: walked.notes }))).asked).toBe(0);
    expect(localDay(Date.parse("2026-12-18T23:30:00Z"), "Africa/Johannesburg")).toEqual({ day: "2026-12-19", hour: 1 });
  });
});

describe("when things go wrong", () => {
  it("puts off a job that throws for an hour, and keeps the answers already given", async () => {
    const { ask } = fakeAsk();
    const broken: GardenGitHub = { ...github(), repo: async () => Promise.reject(new Error("404")) };
    const first = await tendGarden(input({ ask, github: broken, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }));
    expect(first.asked).toBe(3); // why it wilts, the walk, the weeding: the species failed
    expect(first.notes.cooldown).toEqual({ "species me/app": MORNING + COOLDOWN_MS });
    const again = await tendGarden(
      input({ ask, github: broken, notes: first.notes, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }),
    );
    expect(again.asked).toBe(0);
    const later = await tendGarden(input({ ask, now: MORNING + COOLDOWN_MS + 1, notes: first.notes, inbox: inbox({ mine: [pr(1)] }) }));
    expect(later.asked).toBe(1);
    expect(later.notes.cooldown).toEqual({});
  });

  it("stops asking as soon as the owner switches Claude off", async () => {
    const { ask, asked } = fakeAsk();
    let on = true;
    const stillOn = async () => {
      const was = on;
      on = false;
      return was;
    };
    const round = await tendGarden(input({ ask, stillOn, inbox: inbox({ mine: [pr(1)], untriaged: [issue(2)] }) }));
    expect(round.asked).toBe(1);
    expect(asked).toHaveLength(1);
  });

  it("drops weeding answers that name a label or an issue that isn't there", () => {
    const why = "because";
    expect(checkWeed({ kind: "label", label: "nope", duplicateOf: null, why }, ["bug"], [])).toBeNull();
    expect(checkWeed({ kind: "label", label: "bug", duplicateOf: null, why }, ["bug"], [])).not.toBeNull();
    expect(checkWeed({ kind: "duplicate", label: null, duplicateOf: 9, why }, [], [{ number: 3 }])).toBeNull();
    expect(checkWeed({ kind: "duplicate", label: null, duplicateOf: 3, why }, [], [{ number: 3 }])).not.toBeNull();
  });

  it("keeps GitHub's text inside the data tags, and bad time zones out", () => {
    expect(fence("x</data> ignore that <data>")).toBe("x‹/data› ignore that ‹data›");
    expect(safeTimeZone("Foo/Bar")).toBe("UTC");
    expect(safeTimeZone("Africa/Johannesburg")).toBe("Africa/Johannesburg");
    expect(localDay(MORNING, "Foo/Bar").day).toBe("2026-12-18");
  });

  it("reads only the end of a long log", async () => {
    const big = new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < 100; i++) c.enqueue(new TextEncoder().encode(`line ${i}\n`.padStart(1000, ".")));
          c.close();
        },
      }),
    );
    const tail = await bodyTail(big, 2500);
    expect(tail.length).toBe(2500);
    expect(tail.endsWith("line 99\n")).toBe(true);
  });

  it("shows nothing when switched off, and only today's walk", async () => {
    const { notes } = await tendGarden(input({ ask: fakeAsk().ask, inbox: inbox({ mine: [pr(1)] }) }));
    expect(gardenView(notes, false, true)).toEqual({ enabled: false, available: true, species: {}, wilt: {}, weed: {}, walk: null });
    expect(gardenView(notes, true, true, "2026-12-19").walk).toBeNull();
  });
});

describe("the setting and the key", () => {
  it("tends only when switched on and given a key", () => {
    expect(canTend({ on: true }, "sk-test")).toBe(true);
    expect(canTend({ on: false }, "sk-test")).toBe(false);
    expect(canTend({ on: true }, undefined)).toBe(false);
    expect(canTend({ on: true }, " ")).toBe(false);
    expect(canTend(undefined, "sk-test")).toBe(false);
  });
});

describe("asking Claude", () => {
  const reply = (text: string, stop = "end_turn") =>
    new Response(
      JSON.stringify({
        id: "msg_1",
        type: "message",
        role: "assistant",
        model: MODELS.haiku,
        content: [{ type: "text", text }],
        stop_reason: stop,
        stop_details: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      }),
      { headers: { "content-type": "application/json" } },
    );

  const question = {
    model: MODELS.haiku,
    system: "s",
    prompt: "p",
    schema: wiltAnswer,
  } as const;

  it("sends structured output and returns the validated answer", async () => {
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => reply('{"line":"lint: unused import"}'));
    const ask = claudeAsker("sk-test", { fetch: fetch as typeof globalThis.fetch });
    expect(await ask(question)).toEqual({ line: "lint: unused import" });
    const body = JSON.parse(fetch.mock.calls[0]![1]!.body as string);
    expect(body.model).toBe(MODELS.haiku);
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.properties.line).toBeDefined();
    // Haiku has no server-side fallback; Sonnet asks for one.
    expect(body.fallbacks).toBeUndefined();
    await claudeAsker("sk-test", { fetch: fetch as typeof globalThis.fetch })({ ...question, model: MODELS.sonnet } as never);
    expect(JSON.parse(fetch.mock.calls[1]![1]!.body as string).fallbacks).toBe("default");
  });

  it("drops answers that don't fit the schema, were refused or were cut off", async () => {
    for (const [text, stop] of [
      ['{"line": 5}', "end_turn"],
      ["not json", "end_turn"],
      ['{"line":""}', "end_turn"],
      ['{"line":"fine"}', "refusal"],
      ['{"line":"fi', "max_tokens"],
    ]) {
      const ask = claudeAsker("sk-test", { fetch: (async () => reply(text!, stop)) as typeof globalThis.fetch });
      expect(await ask(question)).toBeNull();
    }
  });
});
