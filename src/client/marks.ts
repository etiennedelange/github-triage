// Snoozed and triaged items, kept in this browser: GitHub has nowhere to put them.

import { z } from "zod";

import type { Mark, Marks } from "@/lib/workbench";

import { createStore } from "./store";

const marks = createStore<Marks>(
  {},
  {
    key: "triage-marks",
    parse: (raw) =>
      z
        .record(
          z.string(),
          z.union([z.object({ kind: z.literal("snoozed"), until: z.number() }), z.object({ kind: z.literal("triaged"), at: z.string() })]),
        )
        .parse(raw),
  },
);
export const useMarks = marks.useValue;

const live = (all: Marks): Marks => Object.fromEntries(Object.entries(all).filter(([, m]) => m.kind === "triaged" || m.until > Date.now()));

export const mark = (id: string, value: Mark) => marks.set((all) => ({ ...live(all), [id]: value }));
export const unmark = (id: string) => marks.set((all) => Object.fromEntries(Object.entries(live(all)).filter(([key]) => key !== id)));

const at = (days: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.getTime();
};
export const SNOOZES: { label: string; until: () => number }[] = [
  { label: "For 3 hours", until: () => Date.now() + 3 * 3_600_000 },
  { label: "Until tomorrow, 9:00", until: () => at(1, 9) },
  { label: "Until next Monday, 9:00", until: () => at((8 - new Date().getDay()) % 7 || 7, 9) },
];
