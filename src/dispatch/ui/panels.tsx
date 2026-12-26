// The nine workbench panels: a shared frame (header, menu, drag, resize) and what goes inside.

import { cn } from "cn";
import {
  AlertTriangle,
  BarChart3,
  ChevronDown,
  CircleDot,
  Ellipsis,
  GitBranch,
  GitPullRequest,
  GripVertical,
  Hammer,
  Layers,
  type LucideIcon,
  MessageSquareText,
  Newspaper,
  Shield,
  ShieldAlert,
  Star,
  ThumbsUp,
  Trash2,
  Upload,
  UserPlus,
  XCircle,
} from "lucide-react";
import { motion } from "motion/react";
import { useRef, useState, type ReactNode } from "react";

import { inboxItems, isMine, isReview, repoHealth, SEVERITIES, SEVERITY_LABEL, SEVERITY_TONE } from "../domain/triage";
import type { ActivityEvent, ActivityKind, Branch, CheckRun, Repository } from "../domain/types";
import {
  activeWorkspace,
  changePanel,
  movePanel,
  PANELS,
  ROW_LIMITS,
  togglePanel,
  WIDTH_STEPS,
  WIDTHS,
  type Panel,
  type PanelKind,
  type Width,
} from "../domain/workspaces";
import { confirming, deleteBranch, openDetail, openItem, seen, sync, useView, workspaces } from "../state";
import {
  Age,
  AlertsUnchecked,
  Badge,
  Button,
  Dot,
  Empty,
  IconButton,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuLine,
  MenuRadio,
  MenuRadioGroup,
  MenuRoot,
  MenuSub,
  MenuTrigger,
  Skeleton,
  TextLink,
} from "./primitives";
import { PanelRow } from "./rows";

export const PANEL_ICON: Record<PanelKind, LucideIcon> = {
  queue: Layers,
  pulse: BarChart3,
  mine: GitPullRequest,
  security: Shield,
  branches: GitBranch,
  activity: Newspaper,
  reviews: MessageSquareText,
  issues: CircleDot,
  builds: Hammer,
};
const FULL_VIEW: Record<PanelKind, { href: string; label: string }> = {
  queue: { href: "#inbox", label: "Open the inbox" },
  pulse: { href: "#repositories", label: "All repositories" },
  mine: { href: "#my-work", label: "All my work" },
  security: { href: "#security", label: "All alerts" },
  branches: { href: "#repositories", label: "Branches by repository" },
  activity: { href: "#activity", label: "Full journal" },
  reviews: { href: "#reviews", label: "All reviews" },
  issues: { href: "#my-work", label: "All my work" },
  builds: { href: "#inbox-failing", label: "All failing checks" },
};

// --- Rows that aren't triage items ---

/** Commits a day for two weeks. Ink, not a status colour: busy isn't good or bad. */
export function PulseBars({ repo }: { repo: Repository }) {
  const total = repo.commits.reduce((a, b) => a + b, 0);
  const most = Math.max(...repo.commits, 1);
  const label = `${total} commits in 14 days`;
  return (
    <span role="img" aria-label={label} title={label} className="flex h-5 items-end gap-[2px]">
      {repo.commits.map((n, i) => (
        <span key={i} className={cn("w-[3px]", n ? "bg-soft" : "bg-rule-strong")} style={{ height: n ? `${15 + (n / most) * 85}%` : 1 }} />
      ))}
    </span>
  );
}

export function PulseRow({ repo }: { repo: Repository }) {
  const { data, items } = useView();
  const health = repoHealth(repo.id, data, items);
  return (
    <li className="row-hover flex min-h-9 items-center gap-3 border-b py-1.5 last:border-b-0">
      <button
        type="button"
        onClick={() => openDetail({ type: "repo", id: repo.id })}
        className="min-w-0 flex-1 truncate text-left font-mono text-[13px] after:absolute after:inset-0"
      >
        {repo.id}
      </button>
      <span title={health.why}>
        <Badge tone={health.tone}>{health.label}</Badge>
      </span>
      <span className="hidden @3xs:block">
        <PulseBars repo={repo} />
      </span>
    </li>
  );
}

export function BranchRow({ branch }: { branch: Branch }) {
  const { canAct } = useView();
  return (
    <li className="row-hover flex min-h-11 items-center gap-3 border-b py-1.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={() => openDetail({ type: "branch", id: `${branch.repo}:${branch.name}` })}
          className="block max-w-full truncate text-left font-mono text-[13px] after:absolute after:inset-0"
        >
          {branch.name}
        </button>
        <span className="flex flex-wrap gap-x-3 text-xs text-soft">
          <span>{branch.why}</span>
          <Age at={branch.lastCommitAt} />
        </span>
      </div>
      <IconButton
        icon={Trash2}
        label={`Delete ${branch.name}`}
        disabled={!canAct}
        className="relative z-10 size-7"
        onClick={() => confirming.set(deleteBranch(branch.repo, branch.name))}
      />
    </li>
  );
}

export function CheckRow({ run }: { run: CheckRun }) {
  const tone = run.conclusion === "failure" ? "red" : run.conclusion === "running" ? "violet" : "green";
  const words = run.conclusion === "failure" ? "Failed" : run.conclusion === "running" ? "Running" : "Passed";
  const open = () => (run.pr ? openItem(`${run.repo}#${run.pr}`) : openDetail({ type: "repo", id: run.repo }));
  return (
    <li className="row-hover flex min-h-11 items-center gap-2.5 border-b py-1.5 last:border-b-0">
      <Dot tone={tone} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={open} className="block max-w-full truncate text-left text-sm after:absolute after:inset-0">
          {run.name}
          {run.pr && <span className="ml-2 font-mono text-xs text-faint">#{run.pr}</span>}
        </button>
        <span className="block truncate text-xs text-soft">{run.summary ?? <span className="font-mono">{run.repo}</span>}</span>
      </div>
      <Age at={run.at} />
      <Badge tone={tone}>{words}</Badge>
    </li>
  );
}

const ACTIVITY: Record<ActivityKind, { icon: LucideIcon; tone: string }> = {
  star: { icon: Star, tone: "plain" },
  ready: { icon: ThumbsUp, tone: "green" },
  assigned: { icon: UserPlus, tone: "violet" },
  review: { icon: MessageSquareText, tone: "violet" },
  failed: { icon: XCircle, tone: "red" },
  changes: { icon: AlertTriangle, tone: "amber" },
  alert: { icon: ShieldAlert, tone: "red" },
  push: { icon: Upload, tone: "plain" },
};
export function ActivityRow({ event, withRepo }: { event: ActivityEvent; withRepo?: boolean }) {
  const { items } = useView();
  const read = seen.useValue();
  const { icon: Icon, tone } = ACTIVITY[event.kind];
  const open = items.some((i) => i.id === event.subject);
  const unread = !read.includes(event.id);
  const go = () => (event.subject && open ? openItem(event.subject) : openDetail({ type: "repo", id: event.repo }));
  return (
    <li className="row-hover flex min-h-9 items-center gap-3 border-b py-1.5 last:border-b-0">
      <Icon aria-hidden data-tone={tone} className="size-4 shrink-0 text-tone" strokeWidth={1.75} />
      <button
        type="button"
        onClick={go}
        className={cn("min-w-0 flex-1 text-left text-sm after:absolute after:inset-0", !unread && "text-soft")}
      >
        {event.actor && <span className="font-medium">{event.actor} </span>}
        {event.text}
        {unread && <span className="sr-only"> (new)</span>}
        {withRepo && event.kind !== "star" && <span className="ml-3 font-mono text-xs text-faint">{event.repo}</span>}
      </button>
      {unread && <Dot tone="orange" className="size-1.5" />}
      <span className="text-soft">
        <Age at={event.at} />
      </span>
    </li>
  );
}

/** Each severity with its newest alert, so the count says what it's about. */
export function SeverityRows() {
  const { active } = useView();
  return SEVERITIES.map((s) => {
    const alerts = active.filter((i) => i.kind === "alert" && i.alert.severity === s);
    const n = alerts.length;
    return (
      <li key={s} className="row-hover flex items-center gap-2.5 border-b py-2 last:border-b-0">
        <Dot tone={n ? SEVERITY_TONE[s] : "plain"} className={n ? "" : "opacity-40"} />
        <div className="min-w-0 flex-1">
          <a href="#security" className={cn("block after:absolute after:inset-0", !n && "text-faint")}>
            {SEVERITY_LABEL[s]}
          </a>
          {n > 0 && <span className="line-clamp-2 text-xs text-soft">{alerts[0].title}</span>}
        </div>
        <span className={cn("font-serif text-xl leading-none", !n && "text-faint")}>{n}</span>
      </li>
    );
  });
}

// --- Contents ---

type Content = { count?: number; rows: ReactNode[]; empty: string; unchecked?: boolean };

function useContent(panel: Panel): Content {
  const { data, active: all, marks, now } = useView();
  const mineOnly = <T extends { repo: string }>(xs: T[]) => (panel.repo ? xs.filter((x) => x.repo === panel.repo) : xs);
  const active = mineOnly(all);
  const items = (list: typeof active, detail = false) => list.map((i) => <PanelRow key={i.id} item={i} detail={detail} />);
  switch (panel.kind) {
    case "queue": {
      const list = inboxItems(active, "all", marks, now);
      return { count: list.length, rows: items(list), empty: "Nothing needs you right now." };
    }
    case "mine": {
      const list = active.filter((i) => i.kind === "pr" && isMine(i));
      return { count: list.length, rows: items(list, true), empty: "You have no open pull requests." };
    }
    case "reviews": {
      const list = active.filter(isReview);
      return { count: list.length, rows: items(list, true), empty: "Nobody is waiting for your review." };
    }
    case "issues": {
      const list = active.filter((i) => i.kind === "issue" && i.assigned);
      return { count: list.length, rows: items(list, true), empty: "No issues are assigned to you." };
    }
    case "security": {
      const list = active.filter((i) => i.kind === "alert");
      const rows = panel.repo ? items(list) : list.length ? [<SeverityRows key="all" />] : [];
      return { count: list.length, rows, empty: "No open alerts.", unchecked: data.alerts === null };
    }
    case "pulse": {
      const repos = data.repos.filter((r) => !panel.repo || r.id === panel.repo);
      return { rows: repos.map((r) => <PulseRow key={r.id} repo={r} />), empty: "No repositories in this selection." };
    }
    case "branches": {
      const list = mineOnly(data.branches);
      return {
        count: list.length,
        rows: list.map((b) => <BranchRow key={b.repo + b.name} branch={b} />),
        empty: "No branches to clean up.",
      };
    }
    case "activity": {
      const list = mineOnly(data.activity).toSorted((a, b) => b.at.localeCompare(a.at));
      return { rows: list.map((e) => <ActivityRow key={e.id} event={e} />), empty: "Nothing has happened here lately." };
    }
    case "builds": {
      const order = { failure: 0, running: 1, success: 2 };
      const list = mineOnly(data.checks).toSorted((a, b) => order[a.conclusion] - order[b.conclusion] || b.at.localeCompare(a.at));
      return {
        count: list.filter((c) => c.conclusion === "failure").length,
        rows: list.map((c) => <CheckRow key={c.id} run={c} />),
        empty: "No checks have run.",
      };
    }
  }
}

// --- Frame ---

const SPAN: Record<Width, string> = {
  2: "@2xl/grid:col-span-3 @4xl/grid:col-span-2",
  3: "@2xl/grid:col-span-3",
  4: "@2xl/grid:col-span-3 @4xl/grid:col-span-4",
  6: "@2xl/grid:col-span-6",
};
const edit = (kind: PanelKind, change: Partial<Panel>) => workspaces.set((s) => changePanel(s, kind, change));

function PanelMenu({ panel, index, last }: { panel: Panel; index: number; last: boolean }) {
  const { data } = useView();
  const move = (to: number) => workspaces.set((s) => movePanel(s, panel.kind, to));
  const filters = panel.kind !== "pulse";
  return (
    <MenuRoot>
      <MenuTrigger asChild>
        <IconButton icon={Ellipsis} label={`${PANELS[panel.kind]} options`} className="size-7" />
      </MenuTrigger>
      <MenuContent>
        <MenuItem onSelect={() => (location.hash = FULL_VIEW[panel.kind].href)}>{FULL_VIEW[panel.kind].label}</MenuItem>
        <MenuItem onSelect={() => void sync()}>Sync now</MenuItem>
        <MenuLine />
        <MenuItem disabled={index === 0} onSelect={() => move(index - 1)}>
          Move earlier
        </MenuItem>
        <MenuItem disabled={last} onSelect={() => move(index + 1)}>
          Move later
        </MenuItem>
        <MenuSub label="Width">
          <MenuRadioGroup value={String(panel.width)} onValueChange={(w) => edit(panel.kind, { width: Number(w) as Width })}>
            {WIDTH_STEPS.map((w) => (
              <MenuRadio key={w} value={String(w)}>
                {WIDTHS[w]}
              </MenuRadio>
            ))}
          </MenuRadioGroup>
        </MenuSub>
        {filters && (
          <MenuSub label="Repository">
            <MenuRadioGroup value={panel.repo ?? ""} onValueChange={(repo) => edit(panel.kind, { repo: repo || undefined })}>
              <MenuRadio value="">All repositories</MenuRadio>
              {data.repos.map((r) => (
                <MenuRadio key={r.id} value={r.id}>
                  <span className="font-mono text-[13px]">{r.id}</span>
                </MenuRadio>
              ))}
            </MenuRadioGroup>
          </MenuSub>
        )}
        <MenuSub label="Rows">
          <MenuRadioGroup value={String(panel.rows ?? 5)} onValueChange={(n) => edit(panel.kind, { rows: Number(n) })}>
            {ROW_LIMITS.map((n) => (
              <MenuRadio key={n} value={String(n)}>
                Up to {n}
              </MenuRadio>
            ))}
          </MenuRadioGroup>
        </MenuSub>
        <MenuLine />
        <MenuLabel>Bring it back from Panels, above the grid</MenuLabel>
        <MenuItem onSelect={() => workspaces.set((s) => togglePanel(s, panel.kind))}>Hide panel</MenuItem>
      </MenuContent>
    </MenuRoot>
  );
}

/** The right edge: drag it, or use the arrow keys, to step through the widths. */
function ResizeEdge({ panel }: { panel: Panel }) {
  const from = useRef<{ x: number; width: Width; column: number } | null>(null);
  const step = (by: number) => {
    const next = WIDTH_STEPS[WIDTH_STEPS.indexOf(panel.width) + by];
    if (next) edit(panel.kind, { width: next });
  };
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
    <div
      role="slider"
      tabIndex={0}
      aria-label={`${PANELS[panel.kind]} width`}
      aria-valuemin={0}
      aria-valuemax={WIDTH_STEPS.length - 1}
      aria-valuenow={WIDTH_STEPS.indexOf(panel.width)}
      aria-valuetext={WIDTHS[panel.width]}
      title="Drag to resize"
      className="absolute inset-y-3 -right-1.5 z-20 hidden w-2.5 cursor-ew-resize touch-none rounded-full transition-colors hover:bg-orange/50 @4xl/grid:block"
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          step(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
      onPointerDown={(e) => {
        const grid = e.currentTarget.closest("[data-grid]");
        if (!grid) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, width: panel.width, column: grid.clientWidth / 6 };
      }}
      onPointerMove={(e) => {
        const start = from.current;
        if (!start) return;
        const wanted = start.width + (e.clientX - start.x) / start.column;
        const nearest = WIDTH_STEPS.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a));
        if (nearest !== panel.width) edit(panel.kind, { width: nearest });
      }}
      onPointerUp={() => (from.current = null)}
      onPointerCancel={() => (from.current = null)}
    />
  );
}

function PanelBody({ panel, content }: { panel: Panel; content: Content }) {
  const { loading } = useView();
  if (loading) return <Skeleton />;
  if (content.unchecked) return <AlertsUnchecked />;
  if (!content.rows.length)
    return (
      <Empty title={content.empty}>
        {panel.repo && (
          <p>
            Only showing <span className="font-mono text-xs">{panel.repo}</span>.{" "}
            <button type="button" className="underline underline-offset-4" onClick={() => edit(panel.kind, { repo: undefined })}>
              Show all repositories
            </button>
          </p>
        )}
      </Empty>
    );
  return <ul>{content.rows.slice(0, panel.rows ?? 5)}</ul>;
}

type Drag = { kind: PanelKind; over?: PanelKind } | null;

function WorkbenchPanel({
  panel,
  index,
  last,
  drag,
  setDrag,
}: {
  panel: Panel;
  index: number;
  last: boolean;
  drag: Drag;
  setDrag: (d: Drag) => void;
}) {
  const { loading } = useView();
  const content = useContent(panel);
  const Icon = PANEL_ICON[panel.kind];
  const name = PANELS[panel.kind];
  const target = drag?.over === panel.kind && drag.kind !== panel.kind;
  const limit = panel.rows ?? 5;
  const hidden = panel.kind === "security" && !panel.repo ? 0 : content.rows.length - limit;
  const move = (to: number) => {
    workspaces.set((s) => movePanel(s, panel.kind, to));
    // Moving the node can drop focus; keep it so the next arrow key works.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-grip="${panel.kind}"]`)?.focus());
  };
  return (
    <motion.section
      layout="position"
      transition={{ duration: 0.22, ease: [0.2, 0.7, 0.2, 1] }}
      aria-label={name}
      className={cn("relative", SPAN[panel.width])}
    >
      {/* The drop target is a plain element: motion's own drag props would shadow the browser's. */}
      <div
        className={cn(
          "@container flex h-full flex-col rounded-lg border bg-surface/55 px-4 transition-[border-color,opacity]",
          target && "border-orange",
          drag?.kind === panel.kind && "opacity-40",
        )}
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          if (drag.over !== panel.kind) setDrag({ ...drag, over: panel.kind });
        }}
        onDrop={(e) => {
          if (!drag) return;
          e.preventDefault();
          workspaces.set((s) => movePanel(s, drag.kind, index));
          setDrag(null);
        }}
      >
        <header className={cn("flex h-12 items-center gap-2", !panel.collapsed && "border-b")}>
          <button
            type="button"
            data-grip={panel.kind}
            draggable
            aria-label={`Move ${name}: drag, or use the arrow keys`}
            title="Drag to move, or use the arrow keys"
            className="-ml-2.5 cursor-grab text-rule-strong hover:text-soft active:cursor-grabbing"
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", panel.kind);
              const box = e.currentTarget.closest("section");
              if (box) e.dataTransfer.setDragImage(box, 12, 24);
              setDrag({ kind: panel.kind });
            }}
            onDragEnd={() => setDrag(null)}
            onKeyDown={(e) => {
              const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
              if (!by) return;
              e.preventDefault();
              if (index + by >= 0) move(index + by);
            }}
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
          <Icon aria-hidden className="size-[17px] shrink-0 text-soft" strokeWidth={1.75} />
          <h3 className="truncate font-serif text-[17px] font-semibold tracking-[-0.01em]">{name}</h3>
          {!loading && !content.unchecked && content.count !== undefined && (
            <span className="font-mono text-xs text-soft">
              {content.count}
              {panel.kind === "builds" && " failing"}
            </span>
          )}
          {panel.repo && <span className="truncate font-mono text-xs text-orange">{panel.repo}</span>}
          <span className="ml-auto flex">
            <IconButton
              icon={ChevronDown}
              label={panel.collapsed ? `Expand ${name}` : `Collapse ${name}`}
              aria-expanded={!panel.collapsed}
              className={cn("size-7 transition-transform", panel.collapsed && "-rotate-90")}
              onClick={() => edit(panel.kind, { collapsed: !panel.collapsed })}
            />
            <PanelMenu panel={panel} index={index} last={last} />
          </span>
        </header>
        {!panel.collapsed && (
          <>
            <div className="flex-1 py-1">
              <PanelBody panel={panel} content={content} />
            </div>
            <footer className="flex h-10 items-center justify-between border-t text-[13px]">
              <TextLink href={FULL_VIEW[panel.kind].href}>{FULL_VIEW[panel.kind].label}</TextLink>
              {!loading && hidden > 0 && <span className="text-xs text-faint">{hidden} more</span>}
            </footer>
          </>
        )}
      </div>
      <ResizeEdge panel={panel} />
    </motion.section>
  );
}

export function PanelGrid() {
  const { panels } = activeWorkspace(workspaces.useValue());
  const [drag, setDrag] = useState<Drag>(null);
  if (!panels.length)
    return (
      <Empty title="This workspace has no panels">
        <Button className="mt-3" onClick={() => workspaces.set((s) => togglePanel(s, "queue"))}>
          Add the triage queue
        </Button>
      </Empty>
    );
  return (
    <div className="@container/grid">
      <div data-grid className="grid grid-cols-1 gap-3.5 @2xl/grid:grid-cols-6">
        {panels.map((p, i) => (
          <WorkbenchPanel key={p.kind} panel={p} index={i} last={i === panels.length - 1} drag={drag} setDrag={setDrag} />
        ))}
      </div>
    </div>
  );
}
