// Workspaces: named arrangements of panels, saved in the browser.

import { z } from "zod";

export const PANELS = {
  queue: "Triage queue",
  pulse: "Repository pulse",
  mine: "My pull requests",
  security: "Security watch",
  branches: "Stale branches",
  activity: "Activity journal",
  reviews: "Incoming reviews",
  issues: "Assigned issues",
  builds: "Build monitor",
} as const;
export type PanelKind = keyof typeof PANELS;
export const PANEL_KINDS = Object.keys(PANELS) as PanelKind[];

/** Columns out of six. */
export const WIDTHS = { 2: "One third", 3: "Half", 4: "Two thirds", 6: "Full width" } as const;
export type Width = keyof typeof WIDTHS;
export const WIDTH_STEPS: Width[] = [2, 3, 4, 6];
export const ROW_LIMITS = [3, 5, 10] as const;

const panel = z.object({
  kind: z.enum(PANEL_KINDS as [PanelKind, ...PanelKind[]]),
  width: z.union([z.literal(2), z.literal(3), z.literal(4), z.literal(6)]),
  collapsed: z.boolean().optional(),
  /** Only this repository. */
  repo: z.string().optional(),
  rows: z.number().optional(),
});
export type Panel = z.infer<typeof panel>;
const workspace = z.object({ id: z.string(), name: z.string(), panels: z.array(panel) });
export type Workspace = z.infer<typeof workspace>;
const saved = z.object({ active: z.string(), all: z.array(workspace).min(1) });
export type Workspaces = z.infer<typeof saved>;

const row = (...panels: [PanelKind, Width, number?][]): Panel[] =>
  panels.map(([kind, width, rows]) => (rows ? { kind, width, rows } : { kind, width }));

export const STARTERS: Workspace[] = [
  {
    id: "triage",
    name: "Triage",
    panels: row(["queue", 4], ["pulse", 2], ["mine", 4], ["security", 2], ["branches", 3], ["activity", 3]),
  },
  {
    id: "maintenance",
    name: "Maintenance",
    panels: row(["security", 2], ["builds", 4], ["branches", 3], ["pulse", 3], ["issues", 6]),
  },
  {
    id: "release",
    name: "Release prep",
    panels: row(["mine", 4], ["security", 2], ["builds", 3], ["reviews", 3], ["activity", 6, 3]),
  },
];
export const initial: Workspaces = { active: "triage", all: STARTERS };

export function parseWorkspaces(raw: unknown): Workspaces {
  const value = saved.parse(raw);
  return value.all.some((w) => w.id === value.active) ? value : { ...value, active: value.all[0].id };
}

export const activeWorkspace = (s: Workspaces): Workspace => s.all.find((w) => w.id === s.active) ?? s.all[0];
export const starterFor = (id: string) => STARTERS.find((w) => w.id === id);

const editActive = (s: Workspaces, edit: (panels: Panel[]) => Panel[]): Workspaces => ({
  ...s,
  all: s.all.map((w) => (w.id === s.active ? { ...w, panels: edit(w.panels) } : w)),
});

/** Moves a panel to `to`, an index in the list without it, and keeps it in range. */
export const movePanel = (s: Workspaces, kind: PanelKind, to: number) =>
  editActive(s, (panels) => {
    const moving = panels.find((p) => p.kind === kind);
    if (!moving) return panels;
    const rest = panels.filter((p) => p !== moving);
    return rest.toSpliced(Math.max(0, Math.min(rest.length, to)), 0, moving);
  });
export const changePanel = (s: Workspaces, kind: PanelKind, change: Partial<Panel>) =>
  editActive(s, (panels) => panels.map((p) => (p.kind === kind ? { ...p, ...change } : p)));
export const togglePanel = (s: Workspaces, kind: PanelKind) =>
  editActive(s, (panels) =>
    panels.some((p) => p.kind === kind) ? panels.filter((p) => p.kind !== kind) : [...panels, { kind, width: 3 }],
  );

/** A name nobody else has: "Triage", then "Triage 2". */
export function freeName(s: Workspaces, wanted: string, except?: string): string {
  const base = wanted.trim() || "Untitled";
  const taken = new Set(s.all.filter((w) => w.id !== except).map((w) => w.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}
export const addWorkspace = (s: Workspaces, id: string, name: string, panels: Panel[]): Workspaces => ({
  active: id,
  all: [...s.all, { id, name: freeName(s, name), panels }],
});
export const renameWorkspace = (s: Workspaces, id: string, name: string): Workspaces => ({
  ...s,
  all: s.all.map((w) => (w.id === id ? { ...w, name: freeName(s, name, id) } : w)),
});
/** The last workspace can't be deleted. */
export function removeWorkspace(s: Workspaces, id: string): Workspaces {
  const all = s.all.filter((w) => w.id !== id);
  if (!all.length) return s;
  return { all, active: s.active === id ? all[0].id : s.active };
}
export const resetWorkspace = (s: Workspaces, id: string): Workspaces => {
  const starter = starterFor(id);
  return starter ? { ...s, all: s.all.map((w) => (w.id === id ? { ...w, panels: starter.panels } : w)) } : s;
};
