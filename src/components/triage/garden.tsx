import { ExternalLink, Sprout } from "lucide-react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useId,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
} from "react";

import { setGardenClaude, useActivity, useBranches, useClaudeRuns, useGardenNotes, useSecurity } from "@/client/api";
import { AppLink } from "@/client/url";
import { still, Strokes, useBoil } from "@/components/sketch/pencil";
import type { GardenView } from "@/edge/gardener";
import { gardenFor, type Bed, type GardenInput, type Plant, type Tone } from "@/lib/garden";
import { overlayAlerts } from "@/lib/live";
import { cn } from "@/lib/utils";
import { draw, type Layers, type Stroke } from "@/sketch/engine";
import { FRAMES, plantFrames, plantMorphPlan, seedOf, snapSize, speciesFrames, type PlantKind, type PlantShape } from "@/sketch/plants";

import { ClaudeAction } from "./claude";
import { useLive } from "./live";

// ---------- The list on demand ----------

const LIST_KEY = "triage-list";
const listListeners = new Set<() => void>();
const readList = () => {
  try {
    return localStorage.getItem(LIST_KEY) === "open";
  } catch {
    return false;
  }
};
let listOpen: boolean | undefined;

export function setListOpen(open: boolean) {
  listOpen = open;
  try {
    localStorage.setItem(LIST_KEY, open ? "open" : "closed");
  } catch {
    // private mode: the choice just won't persist
  }
  listListeners.forEach((l) => l());
}
export const toggleList = () => setListOpen(!(listOpen ?? readList()));

/** Whether the panels are showing under the garden. Remembered between visits. */
export function useListOpen(): boolean {
  return useSyncExternalStore(
    (l) => (listListeners.add(l), () => listListeners.delete(l)),
    () => (listOpen ??= readList()),
    () => false,
  );
}

/** The panels' ids, in order: a link or deep link to one opens the list there. */
export const PANEL_IDS = ["review", "mine", "security", "assigned", "incoming", "untriaged", "branches", "activity"];

/** Opens the list and then shows a panel, once it has rendered. */
export function showPanel(id: string, then?: (panel: HTMLElement) => void) {
  setListOpen(true);
  // The panels mount once the list opens and the inbox has loaded: look for a second or so.
  let tries = 60;
  const look = () => {
    const panel = document.getElementById(id);
    if (!panel) return void (--tries > 0 && requestAnimationFrame(look));
    panel.scrollIntoView({ block: "start" });
    then?.(panel);
  };
  requestAnimationFrame(look);
}

/** Links to a panel (`#review`), and arriving with one in the URL, open the list there. */
function usePanelLinks() {
  useEffect(() => {
    const initial = location.hash.slice(1);
    if (PANEL_IDS.includes(initial)) showPanel(initial);
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='#']");
      const id = a?.getAttribute("href")?.slice(1);
      if (!id || !PANEL_IDS.includes(id) || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      history.replaceState(null, "", `#${id}`);
      showPanel(id);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
}

// ---------- Data ----------

/** The garden's inputs beyond the inbox: alerts (live), stale branches, visitors and Claude's runs. */
export function useGardenExtras(): Pick<GardenInput, "alerts" | "branches" | "activity" | "runs"> & { status: GardenStatus } {
  const securityQ = useSecurity();
  const branchesQ = useBranches();
  const activityQ = useActivity();
  const runsQ = useClaudeRuns();
  const [security, branches, activity, runs] = [securityQ.data, branchesQ.data, activityQ.data, runsQ.data];
  const { alerts: patches } = useLive();
  const alerts = useMemo(
    () => (security?.ok ? overlayAlerts(security.data.alerts, patches, Date.parse(security.data.scannedAt)).items : undefined),
    [security, patches],
  );
  return {
    status: {
      checking: [securityQ, branchesQ, activityQ, runsQ].some((q) => q.isPending),
      alertsMissing: !securityQ.isPending && !security?.ok,
    },
    alerts,
    branches: branches?.ok ? branches.data.branches : undefined,
    activity: activity?.ok ? activity.data.events : undefined,
    runs: runs?.ok ? runs.data : undefined,
  };
}

/** Whether the garden's extras are still on their way, and whether the alerts couldn't be read. */
export type GardenStatus = { checking: boolean; alertsMissing: boolean };

const minuteListeners = new Set<() => void>();
let minute = Date.now();
let minuteTimer: ReturnType<typeof setInterval> | undefined;
/** The time, to the minute: for what goes stale and which visitors have left. */
export function useMinute(): number {
  return useSyncExternalStore(
    (l) => {
      minuteListeners.add(l);
      minuteTimer ??= setInterval(() => {
        minute = Date.now();
        minuteListeners.forEach((f) => f());
      }, 60_000);
      return () => {
        minuteListeners.delete(l);
        if (minuteListeners.size) return;
        clearInterval(minuteTimer);
        minuteTimer = undefined;
      };
    },
    () => minute,
    () => minute,
  );
}

// ---------- Layout ----------

/** Sketch units: a bed's drawing is this wide, and scales to its column. */
const WIDE = { width: 600, perRow: 9 };
/** On a phone, four to a row, so each plant is a comfortable tap. */
const NARROW = { width: 300, perRow: 4 };
const ROW_H = 118;
const SLOT = 62;
const LEFT = 36;

function useNarrow() {
  return useSyncExternalStore(
    (l) => {
      const q = matchMedia("(max-width: 40rem)");
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => matchMedia("(max-width: 40rem)").matches,
    () => false,
  );
}

/** Where each plant stands: in planting order, left to right, row by row. */
function place(count: number, perRow: number) {
  return Array.from({ length: count }, (_, i) => ({
    x: LEFT + (i % perRow) * SLOT + (Math.floor(i / perRow) % 2 ? SLOT / 2 : 0),
    y: (Math.floor(i / perRow) + 1) * ROW_H - 14,
  }));
}

/** The soil under each row, and a few calm tufts: drawn once per bed, four boil frames. */
function soil(rows: number, width: number, seed: number): Layers[] {
  const strokes: Stroke[] = [];
  for (let r = 0; r < rows; r++) {
    const y = (r + 1) * ROW_H - 12;
    const p: Stroke["p"] = [];
    for (let x = 8; x <= width - 8; x += 24) p.push([x, y + Math.sin(x * 0.07 + r) * 1.5]);
    strokes.push({ p, k: "ink" });
    for (let x = 20; x < width - 20; x += 46 + ((x * 13 + r * 7) % 30)) {
      strokes.push({
        p: [
          [x, y + 4],
          [x + 6, y + 4],
        ],
        k: "hat",
      });
      strokes.push({
        p: [
          [x + 14, y + 6],
          [x + 22, y + 6],
        ],
        k: "hat",
      });
    }
  }
  return Array.from({ length: FRAMES }, (_, t) => draw(strokes, seed + t * 7919, 1.2, 1));
}

const COLOUR: Record<Tone, string> = {
  danger: "var(--danger)",
  needs: "var(--c1)",
  calm: "var(--c1)",
};

const HEAD: Record<PlantKind, string> = {
  beetle: "a critical alert",
  beetlehigh: "a high alert",
  aphids: "a pest or two",
  wilt: "wilting: checks failing",
  bud: "waiting for your review",
  stake: "changes requested",
  vines: "tangled: merge conflict",
  fruit: "ripe: ready to merge",
  weedmine: "yours to pull",
  weed: "a weed: nobody's assigned",
  tagged: "someone else planted this",
  bee: "a Dependabot update",
  stem: "growing: awaiting review",
  seedling: "a seedling: draft",
  stalks: "dry stalks to rake up",
  bird: "a visitor",
  gardener: "the gardener",
  calm: "",
};

const headTone = (p: Plant) =>
  p.tone === "danger"
    ? "text-danger-text"
    : p.tone === "needs"
      ? "text-orange-text"
      : p.kind === "gardener"
        ? "text-c3"
        : "text-accent-text";

// ---------- The garden ----------

// ---------- Live changes ----------

/** How long a plant takes to turn into its new look, or to fade when it leaves. */
const MORPH_MS = 900;
const LEAVE_MS = 700;

/**
 * What a garden remembers: the plants it has drawn since it first finished loading. A plant that
 * turns up after that came in live, and sprouts; one that leaves the garden was dealt with, and
 * fades. Before it, nothing moves. One per garden, so a new sign-in starts afresh.
 */
class Memory {
  private seen = new Set<string>();
  /** Whether the garden has finished loading once. */
  settled = false;
  /** The garden finished loading: these plants (shown or capped) were already there. */
  settle(ids: Iterable<string>) {
    for (const id of ids) this.seen.add(id);
    this.settled = true;
  }
  /** Loading again (a new sign-in): hold still until it's done. */
  unsettle() {
    this.settled = false;
  }
  /** Whether a plant came in live, after the garden loaded. */
  isNew(id: string) {
    return this.settled && !this.seen.has(id);
  }
}
const MemoryContext = createContext(new Memory());

/** A plant turning into its new look: from what it was, when it started, how far along. */
type Change = { start: number; t: number; plan: (t: number, frame: number) => Layers };

const begin = (from: PlantShape | null, p: Plant): Change => ({
  start: performance.now(),
  t: 0,
  plan: plantMorphPlan(from, { kind: p.kind, size: p.size }, p.seed),
});

/** Whether this plant is changing, and how far along, redrawing every frame until it's done. */
function usePlantChange(p: Plant): Change | null {
  const memory = useContext(MemoryContext);
  const [change, setChange] = useState<Change | null>(() => (memory.isNew(p.id) && !still() ? begin(null, p) : null));
  const last = useRef<PlantShape>({ kind: p.kind, size: p.size });
  const size = snapSize(p.size);
  useEffect(() => {
    const was = last.current;
    last.current = { kind: p.kind, size: p.size };
    // A new kind or a new size morphs; a new tone only eases its colour (CSS).
    if ((was.kind !== p.kind || snapSize(was.size) !== size) && !still()) setChange(begin(was, { ...p, size }));
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [p.kind, size]);
  const start = change?.start;
  useEffect(() => {
    if (start === undefined) return;
    let raf = 0;
    const step = () => {
      const at = (performance.now() - start) / MORPH_MS;
      // Reduced motion asked for mid-morph: straight to the end.
      if (at >= 1 || still()) return setChange(null);
      setChange((c) => c && { ...c, t: at });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [start]);
  return change;
}

/** A plant that just left the garden, drawn where it stood while it fades. */
type Ghost = { plant: Plant; x: number; y: number; key: number };
let ghostKeys = 0;

/**
 * Plants that left the whole garden (dealt with), not just this bed's cap. `layout` changing (the
 * repo filter, a phone turned) moves every plant, so nothing fades then. `onGone` hears which left.
 */
function useGhosts(
  plants: Plant[],
  spots: { x: number; y: number }[],
  layout: string,
  ids: Set<string>,
  onGone: (ids: string[]) => void,
): Ghost[] {
  const memory = useContext(MemoryContext);
  const before = useRef<{ plants: Plant[]; spots: { x: number; y: number }[]; layout: string }>(null);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const was = before.current;
    before.current = { plants, spots, layout };
    if (!was || was.layout !== layout || !memory.settled) return;
    const gone = was.plants.flatMap((p, i) => (ids.has(p.id) ? [] : [{ plant: p, ...was.spots[i]!, key: ++ghostKeys }]));
    if (!gone.length) return;
    onGone(gone.map((g) => g.plant.id));
    if (still()) return;
    setGhosts((g) => [...g, ...gone]);
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setGhosts((g) => g.filter((x) => !gone.includes(x)));
    }, LEAVE_MS);
    timers.current.add(timer);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [plants, spots, layout]);
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach(clearTimeout);
  }, []);
  return ghosts;
}

// ---------- Claude in the garden ----------

/** What Claude has said about the garden, when it's switched on: none of it is markup. */
const NotesContext = createContext<GardenView | undefined>(undefined);

/** The morning walk's note, on the garden's gate: the Hub sends today's only. */
function WalkNote({ walk }: { walk: GardenView["walk"] }) {
  if (!walk) return null;
  return (
    <aside aria-label="The morning walk" className="sketch-card max-w-2xl px-5 py-3">
      <p className="font-label text-xs text-muted-foreground">the morning walk · from Claude</p>
      <p className="font-hand text-2xl leading-snug text-foreground">{walk.note}</p>
    </aside>
  );
}

/** A bed's species, by its name: a small drawing and a few words from Claude on why. */
function SpeciesMark({ repo, species }: { repo: string; species: GardenView["species"][string] }) {
  const tick = useBoil();
  const d = useMemo(() => speciesFrames(species.species, seedOf(repo)), [species.species, repo])[tick]!;
  const article = /^[aeiou]/.test(species.species) ? "an" : "a";
  return (
    <span className="inline-flex items-baseline gap-1 font-hand text-lg leading-none text-muted-foreground" title={species.detail}>
      <svg
        viewBox="-30 -66 60 72"
        aria-hidden
        className="h-10 w-9 self-end overflow-visible"
        style={{ "--plant-col": "var(--c1)" } as CSSProperties}
      >
        <Strokes d={d} />
      </svg>
      {article} {species.species} bed
      <span className="sr-only">: {species.detail}</span>
    </span>
  );
}

/** The one setting, in the status bar: Claude in the garden, on or off. */
export function GardenClaudeToggle() {
  const q = useGardenNotes();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const hintId = useId();
  const view = q.data?.ok ? q.data.data : undefined;
  if (!view) return null;
  const hint = !view.available
    ? "Claude in the garden needs ANTHROPIC_API_KEY on the Worker (wrangler secret put ANTHROPIC_API_KEY)"
    : view.enabled
      ? "Claude reads READMEs, failing check logs and unassigned issues to suggest things. It never writes to GitHub. Click to switch off"
      : "Let Claude read READMEs, failing check logs and unassigned issues (sent to Anthropic's API) to give each bed a species, say why a PR wilts, write a morning note and suggest weeding. It never writes to GitHub";
  const label = !view.available ? "No key" : view.enabled ? "On" : "Off";
  const toggle = () => {
    if (!view.available || busy) return;
    setBusy(true);
    setFailed(false);
    setGardenClaude(!view.enabled)
      .then((ok) => setFailed(!ok))
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button
        type="button"
        aria-pressed={view.available ? view.enabled : undefined}
        aria-disabled={!view.available || busy}
        aria-busy={busy}
        aria-describedby={hintId}
        onClick={toggle}
        title={hint}
        className="-my-1 inline-flex items-center gap-1 py-1 hover:text-foreground aria-disabled:hover:text-muted-foreground"
      >
        <Sprout aria-hidden className="size-3" />
        Claude: {label}
        {failed && <span className="text-destructive">(failed)</span>}
      </button>
      <span id={hintId} className="sr-only">
        {hint}
      </span>
    </>
  );
}

/** Which plant's card is showing, and why: the latest pointer or focus event wins. */
type Active = { id: string; via: "hover" | "focus" | "tap" } | null;
type SetActive = (next: Active | ((a: Active) => Active)) => void;

/**
 * Everything waiting on you, drawn as a garden: a bed per repo, a plant per pull request, issue
 * and alert. Plants are links in the tab order (and `j`/`k`), labelled for screen readers. One
 * card shows at a time, for the plant last hovered, focused or tapped.
 */
export function Garden({ input, status }: { input: GardenInput; status?: GardenStatus }) {
  usePanelLinks();
  const garden = useMemo(() => gardenFor(input), [input]);
  const narrow = useNarrow();
  const tend = garden.tend.slice(0, 6);
  const [active, setActiveNow] = useState<Active>(null);
  // A hover lingers a moment, so the pointer can cross to the card.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const setActive = useCallback<SetActive>((next) => {
    clearTimeout(leaving.current);
    setActiveNow(next);
  }, []);
  const leave = useCallback(() => {
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => setActiveNow((a) => (a?.via === "hover" ? null : a)), 250);
  }, []);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const notesQ = useGardenNotes();
  const notes = notesQ.data?.ok && notesQ.data.data.enabled ? notesQ.data.data : undefined;
  // Once the garden has loaded, every plant in it (shown or capped) counts as already there.
  const [memory] = useState(() => new Memory());
  useEffect(() => {
    if (status?.checking) memory.unsettle();
    else memory.settle(garden.ids);
  }, [garden, status?.checking, memory]);

  return (
    <MemoryContext value={memory}>
      <NotesContext value={notes}>
        <section id="garden" tabIndex={-1} aria-labelledby="garden-title" className="scroll-mt-4 space-y-4 outline-none">
          <h2 id="garden-title" className="sr-only">
            The garden
          </h2>
          <WalkNote walk={notes?.walk ?? null} />
          {tend.length > 0 && (
            <nav aria-label="Tend first" className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <span className="font-hand text-2xl leading-none text-orange-text">tend first</span>
              {tend.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => document.querySelector<HTMLElement>(`[data-plant="${CSS.escape(p.id)}"]`)?.focus()}
                  className="min-h-8 text-left text-sm hover:text-c1"
                >
                  {HEAD[p.kind]} <span className="text-muted-foreground">· {p.repo.split("/")[1]}</span>
                  <span className="sr-only">: {p.title}</span>
                </button>
              ))}
            </nav>
          )}

          {garden.plants === 0 ? (
            <p className="sketch-box px-4 py-6 font-hand text-2xl text-c3">
              {status?.checking
                ? "Walking the garden…"
                : status?.alertsMissing
                  ? "Nothing growing that I can see, but I couldn't check the security alerts."
                  : `Nothing growing${input.repo ? ` in ${input.repo}` : ""}: a tidy garden.`}
            </p>
          ) : (
            <>
              {status?.alertsMissing && (
                <p className="font-hand text-xl text-danger-text">I couldn't check the security alerts: pests may be missing.</p>
              )}
              <div className={cn("grid items-start gap-x-6 gap-y-4", !input.repo && "lg:grid-cols-2")}>
                {garden.beds.map((bed) => (
                  <BedView
                    key={bed.repo}
                    bed={bed}
                    narrow={narrow}
                    alone={!!input.repo}
                    active={active && bed.plants.some((p) => p.id === active.id) ? active.id : null}
                    setActive={setActive}
                    leave={leave}
                    ids={garden.ids}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      </NotesContext>
    </MemoryContext>
  );
}

/** Whether an element is on screen: a bed off screen doesn't boil. */
function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOn(!!e?.isIntersecting), {
      rootMargin: "100px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on] as const;
}

/** The next or previous plant in the garden, from a plant or a card. */
const plantBeside = (from: Element, step: 1 | -1) => {
  const all = [...document.querySelectorAll<HTMLElement>("[data-plant]")];
  const id = from.closest("[data-card]")?.getAttribute("data-card") ?? from.getAttribute("data-plant");
  const i = all.findIndex((el) => el.dataset.plant === id);
  return i < 0 ? undefined : all[i + step];
};

const BedView = memo(function BedView({
  bed,
  narrow,
  alone,
  active,
  setActive,
  leave,
  ids,
}: {
  bed: Bed;
  narrow: boolean;
  alone: boolean;
  active: string | null;
  setActive: SetActive;
  leave: () => void;
  ids: Set<string>;
}) {
  const { width, perRow } = narrow ? NARROW : alone ? { width: 1200, perRow: 19 } : WIDE;
  const spots = useMemo(() => place(bed.plants.length, perRow), [bed.plants.length, perRow]);
  // The focused plant was dealt with: keep focus in the bed, on its next plant or its name.
  const [ref, onScreen] = useOnScreen<HTMLElement>();
  const onGone = (gone: string[]) => {
    if (!active || !gone.includes(active) || document.activeElement !== document.body) return;
    const next = ref.current?.querySelector<HTMLElement>("[data-plant]") ?? ref.current?.querySelector<HTMLElement>("h3 a");
    setActive(null);
    next?.focus();
  };
  const ghosts = useGhosts(bed.plants, spots, `${width}:${perRow}`, ids, onGone);
  const rows = Math.max(1, Math.ceil(bed.plants.length / perRow));
  const height = rows * ROW_H;
  const tick = useBoil(onScreen);
  const ground = useMemo(() => soil(rows, width, bed.repo.length * 131), [rows, width, bed.repo]);
  const at = bed.plants.findIndex((p) => p.id === active);
  const shown = at >= 0 ? bed.plants[at] : undefined;
  const titleId = `bed-${bed.repo}`;
  const species = useContext(NotesContext)?.species[bed.repo];

  // Focus leaving the bed (not just moving from a plant to its card) puts the card away.
  const onBlur = (e: React.FocusEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setActive((a) => (a && a.via !== "hover" && bed.plants.some((p) => p.id === a.id) ? null : a));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && active) {
      // Back to the plant first (its focus would show the card), then put the card away.
      document.querySelector<HTMLElement>(`[data-plant="${CSS.escape(active)}"]`)?.focus();
      setActive(null);
      return;
    }
    if (e.key !== "Tab") return;
    // Tab from a plant whose card has controls goes into the card; out of the card, on to the plants.
    const target = e.target as HTMLElement;
    const card = e.currentTarget.querySelector<HTMLElement>("[data-card]");
    const controls = card ? [...card.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]:not([tabindex='-1'])")] : [];
    if (!card || !controls.length) return;
    if (!e.shiftKey && target.dataset.plant === active) {
      e.preventDefault();
      controls[0]!.focus();
    } else if (card.contains(target)) {
      const edge = e.shiftKey ? controls[0] : controls.at(-1);
      if (target !== edge) return;
      const next = e.shiftKey ? document.querySelector<HTMLElement>(`[data-plant="${CSS.escape(active!)}"]`) : plantBeside(target, 1);
      if (!next) return;
      e.preventDefault();
      next.focus();
    }
  };

  return (
    // The handlers here manage the card for the plants inside: they're links, so the bed needn't be.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section ref={ref} aria-labelledby={titleId} className="relative min-w-0" onMouseLeave={leave} onBlur={onBlur} onKeyDown={onKeyDown}>
      <header className="flex items-baseline gap-3">
        <h3 id={titleId} className="text-[15px]">
          <AppLink href={`/?repo=${encodeURIComponent(bed.repo)}`} className="hover:text-c1" title={`Only ${bed.repo}`}>
            {bed.repo.split("/")[1]}
          </AppLink>
        </h3>
        <span className={cn("font-hand text-xl leading-none", bed.waiting ? "text-orange-text" : "text-muted-foreground")}>
          {bed.waiting ? `${bed.waiting} need${bed.waiting === 1 ? "s" : ""} you` : "all calm"}
        </span>
        {species && <SpeciesMark repo={bed.repo} species={species} />}
        {bed.more > 0 && (
          <AppLink
            href={`/?repo=${encodeURIComponent(bed.repo)}`}
            className="ml-auto font-label text-sm text-muted-foreground underline-offset-4 hover:text-c1 hover:underline"
          >
            +{bed.more} more in the seed packet
          </AppLink>
        )}
      </header>
      <svg
        viewBox={`0 -8 ${width} ${height + 8}`}
        className="block h-auto w-full overflow-visible"
        role="group"
        aria-label={`${bed.repo}: ${bed.plants.length} plants`}
      >
        <Strokes d={ground[tick]!}>
          {bed.plants.map((p, i) => (
            <PlantLink
              key={p.id}
              plant={p}
              x={spots[i]!.x}
              y={spots[i]!.y}
              frame={(tick + p.seed) % FRAMES}
              lit={p.id === active}
              setActive={setActive}
              leave={leave}
            />
          ))}
          {ghosts.map((g) => (
            <g
              key={`ghost:${g.key}`}
              aria-hidden
              className="garden-leaving"
              style={{ "--plant-col": COLOUR[g.plant.tone] } as CSSProperties}
            >
              <PlantDrawing d={plantFrames(g.plant.kind, g.plant.seed, g.plant.size)[0]!} x={g.x} y={g.y} />
            </g>
          ))}
        </Strokes>
      </svg>
      {shown && (
        <Card
          plant={shown}
          left={(spots[at]!.x / width) * 100}
          top={(spots[at]!.y / (height + 8)) * 100}
          onEnter={() => setActive((a) => a ?? { id: shown.id, via: "hover" })}
        />
      )}
    </section>
  );
});

const PlantLink = memo(function PlantLink({
  plant: p,
  x,
  y,
  frame,
  lit,
  setActive,
  leave,
}: {
  plant: Plant;
  x: number;
  y: number;
  frame: number;
  lit: boolean;
  setActive: SetActive;
  leave: () => void;
}) {
  const change = usePlantChange(p);
  const d = change ? change.plan(change.t, frame) : plantFrames(p.kind, p.seed, p.size)[frame]!;
  const style = { "--plant-col": COLOUR[p.tone] } as CSSProperties;
  const pointer = useRef("");
  return (
    <a
      href={p.url}
      target="_blank"
      rel="noreferrer"
      aria-label={p.label}
      data-row-link
      data-plant={p.id}
      data-changing={change ? "" : undefined}
      className="garden-plant"
      onMouseEnter={() => setActive({ id: p.id, via: "hover" })}
      onMouseLeave={leave}
      onFocus={() => setActive((a) => (a?.id === p.id ? a : { id: p.id, via: "focus" }))}
      onPointerDown={(e) => (pointer.current = e.pointerType)}
      onClick={(e) => {
        // On a touch screen the first tap shows the card; a second opens the plant.
        if (pointer.current !== "touch" || lit) return;
        e.preventDefault();
        setActive({ id: p.id, via: "tap" });
      }}
    >
      <g opacity={p.stale ? 0.45 : 1} style={style}>
        <PlantDrawing d={d} x={x} y={y} scale={lit ? 1.12 : 1}>
          {/* The plant's hit area, and its focus ring. */}
          <rect x={-29} y={-100} width={58} height={110} rx={14} className="garden-hit" />
        </PlantDrawing>
      </g>
    </a>
  );
});
/** A plant's pencil lines, standing at x, y. */
function PlantDrawing({ d, x, y, scale = 1, children }: { d: Layers; x: number; y: number; scale?: number; children?: React.ReactNode }) {
  return (
    // A CSS transform, so a plant that moves over (a neighbour left) slides there.
    <g className="garden-at" style={{ transform: `translate(${x}px, ${y}px) scale(${scale})` }}>
      {children}
      {(["hat", "c4", "ink", "c3", "col"] as const).map((k) =>
        d[k] ? (
          <path
            key={k}
            d={d[k]}
            className={k === "col" ? "garden-col" : undefined}
            stroke={k === "col" ? "var(--plant-col)" : k === "c3" ? "var(--c3)" : k === "c4" ? "var(--c4)" : "var(--pen)"}
            strokeWidth={k === "hat" ? 0.9 : k === "col" ? 1.9 : 1.7}
            opacity={k === "hat" ? 0.55 : undefined}
          />
        ) : null,
      )}
    </g>
  );
}

/** What Claude said about this plant: why it wilts, or a weeding suggestion. Plain text. */
function ClaudeSays({ plant: p }: { plant: Plant }) {
  const notes = useContext(NotesContext);
  const wilt = notes?.wilt[p.url];
  const weed = notes?.weed[p.url];
  const suggestion =
    weed?.kind === "label" && weed.label
      ? `label it “${weed.label}”`
      : weed?.kind === "duplicate" && weed.duplicateOf
        ? `probably a duplicate of #${weed.duplicateOf}`
        : weed?.kind === "claude"
          ? "a good one for @claude"
          : undefined;
  if (!wilt && !suggestion) return null;
  return (
    <p className="border-l-2 border-c2 pl-2 text-xs text-fg-muted">
      <span className="font-label text-muted-foreground">Claude: </span>
      {wilt ?? `${suggestion}${weed?.why ? ` (${weed.why})` : ""}`}
    </p>
  );
}

function Card({ plant: p, left, top, onEnter }: { plant: Plant; left: number; top: number; onEnter: () => void }) {
  const right = left >= 55;
  return (
    // Beside its plant: to the right in the bed's left half, to the left in its right half. It
    // hangs from just above its plant but never past its own bed's ground line, so it never
    // covers the bed below: a column the height of the bed, where the space above the card
    // shrinks first and a card taller than the bed grows upward (justify-end), over its own
    // header at most, which the card repeats. Pointing at it keeps it open.
    <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-end">
      <div className="min-h-0 shrink" style={{ height: `max(1.75rem, calc(${top}% - 5.5rem))` }} />
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div
        data-card={p.id}
        onMouseEnter={onEnter}
        className={cn(
          "sketch-card pointer-events-auto flex w-72 shrink-0 flex-col gap-1.5 px-4 pt-3.5 pb-2 text-sm",
          right ? "self-end" : "self-start",
        )}
        style={right ? { marginRight: `calc(${100 - left}% + 2.5rem)` } : { marginLeft: `calc(${left}% + 2.5rem)` }}
      >
        <span className={cn("font-hand text-xl leading-none", headTone(p))}>{HEAD[p.kind]}</span>
        <span className="font-label text-[15px] leading-snug font-bold">{p.title}</span>
        <span className="text-xs text-muted-foreground">
          {p.number !== undefined && `#${p.number} · `}
          {p.repo.split("/")[1]} · {p.detail}
        </span>
        {p.comment && (
          <p className="line-clamp-3 text-xs text-fg-muted">
            <span className="text-muted-foreground">{p.comment.author}:</span> “{p.comment.excerpt}”
          </p>
        )}
        <ClaudeSays plant={p} />
        <div className="flex min-h-9 flex-wrap items-center gap-2">
          <a
            href={p.url}
            target="_blank"
            rel="noreferrer"
            tabIndex={-1}
            className="inline-flex items-center gap-1 font-label text-sm underline-offset-4 hover:text-c1 hover:underline"
          >
            open on GitHub <ExternalLink aria-hidden className="size-3" />
          </a>
          {p.issue && <ClaudeAction issue={p.issue} />}
        </div>
      </div>
      <div className="grow" />
    </div>
  );
}

export type { Plant };
