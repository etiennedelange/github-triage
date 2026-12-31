import { Keyboard, X } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { closeView } from "@/client/url";
import { sync } from "@/client/sync";
import { toast } from "@/client/toasts";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/workbench";

import { Kbd } from "./chips";
import { openCommandBar } from "./command-bar";
import { overlay, useWorkbench } from "./context";
import { itemActions } from "./item-actions";

/*
 * Keyboard shortcuts. Single keys, so they can be switched off (WCAG 2.1.4); Cmd/Ctrl+K for
 * search and Cmd/Ctrl+Shift+D for the theme always work. None fire while you're typing or inside a popover or dialog.
 */

// ---------- On/off (per-viewer convenience, so localStorage) ----------

const STORAGE_KEY = "triage-shortcuts";
const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

function setEnabled(on: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // private mode etc.; the choice just won't persist
  }
  listeners.forEach((l) => l());
}

export function useShortcutsOn(): boolean {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    readEnabled,
    () => true,
  );
}

// ---------- Moving around ----------

/** The nth group's first row, or what unfolds it. */
function focusGroup(n: number) {
  const group = document.querySelectorAll<HTMLElement>("#stream section[id]")[n];
  const target =
    group?.querySelector<HTMLElement>("[data-row-link]") ??
    [...(group?.querySelectorAll<HTMLElement>("button[aria-expanded]") ?? [])].at(-1);
  if (!target) return;
  if (target.matches("[data-row-link]")) target.click();
  target.focus({ preventScroll: true });
  group.scrollIntoView({ block: "nearest" });
}

/** Arrow keys and Enter belong to whatever has focus, unless that's the list or nothing. */
const inList = (el: EventTarget | null) =>
  el === document.body || (el instanceof HTMLElement && (el.id === "stream" || el.matches("[data-row-link]")));

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable ||
    !!el.closest("[role=dialog], [role=menu], dialog"));

// ---------- Keys ----------

/** `step`: moves the selection, once there's a list. */
export function Shortcuts({ step }: { step?: (delta: 1 | -1) => void }) {
  const workbench = useWorkbench();
  const enabled = useShortcutsOn();
  const { resolvedTheme, setTheme } = useTheme();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const toggleTheme = () => setTheme(resolvedTheme === "dark" ? "light" : "dark");
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e.target)) return;
      const key = e.key.toLowerCase();
      // The ones with a modifier are always on.
      if (key === "d" && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey) {
        e.preventDefault();
        return toggleTheme();
      }
      if (key === "k" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        return openCommandBar();
      }
      if (!enabled || e.metaKey || e.ctrlKey || e.altKey) return;

      const { active } = workbench;
      const openActive = () => void (active && window.open(active.url, "_blank", "noreferrer"));
      /** Runs the selected item's action with this key, or says why nothing happened. */
      const perform = (shortcut: "a" | "m" | "d", otherwise: string) => () => {
        const action = active && itemActions(active, workbench).find((a) => a.shortcut === shortcut);
        if (action?.run) action.run();
        else toast({ tone: "error", text: otherwise });
      };
      const actions: Record<string, (() => void) | undefined> = {
        j: () => step?.(1),
        k: () => step?.(-1),
        arrowdown: inList(e.target) ? () => step?.(1) : undefined,
        arrowup: inList(e.target) ? () => step?.(-1) : undefined,
        o: openActive,
        enter: inList(e.target) ? openActive : undefined,
        i: active && (() => overlay.set("inspector")),
        f: active && matchMedia("(min-width: 64rem)").matches ? () => workbench.widen(!workbench.wide) : undefined,
        a: perform("a", "Select an issue that isn't yours to assign it to yourself."),
        m: perform("m", "Select a pull request that's ready to merge."),
        d: perform("d", "Select a branch to delete."),
        r: () => void sync(),
        "/": openCommandBar,
        "?": () => dialog.current?.showModal(),
        // One thing at a time, the last opened first, until nothing is.
        escape: workbench.wide ? () => workbench.widen(false) : active ? workbench.close : closeView,
      };
      const action = /^[1-9]$/.test(key) ? () => focusGroup(Number(key) - 1) : actions[key];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled, resolvedTheme, setTheme, step, workbench]);

  return <ShortcutsDialog ref={dialog} enabled={enabled} />;
}

/** Opens the help dialog: the button in the header, for anyone who doesn't know about `?`. */
export function openShortcuts() {
  document.querySelector<HTMLDialogElement>("dialog#shortcuts")?.showModal();
}

// ---------- Help ----------

const KEYS: [keys: string[], what: string][] = [
  [["j", "↓"], "Next item"],
  [["k", "↑"], "Previous item"],
  [["Enter", "o"], "Open it on GitHub"],
  [["a"], "Assign the issue to yourself"],
  [["m"], "Merge the pull request (asks first)"],
  [["d"], "Delete the branch (asks first)"],
  [["f"], "Give it the full width, or show the list again"],
  [["i"], "Show its details, on small screens"],
  [["1", "–", "9"], "Jump to a group"],
  [["r"], "Sync with GitHub"],
  [["Esc"], "Close what you opened last, until nothing is open"],
  [["?"], "This help"],
];

const LEGEND: [tone: Tone, label: string, meaning: string][] = [
  ["crimson", "Red", "Leaked secrets, critical alerts, failing checks"],
  ["amber", "Amber", "Yours to fix: conflicts, changes requested, high alerts, 14+ days untouched"],
  ["blue", "Blue", "Waiting for your review, keyboard focus, and what just changed"],
  ["emerald", "Green", "Clear to go: ready to merge, checks passing"],
  ["violet", "Violet", "Branches to clean up"],
  ["slate", "Grey", "Can wait: drafts, low alerts, bot updates, stars"],
];

function ShortcutsDialog({ ref, enabled }: { ref: React.Ref<HTMLDialogElement>; enabled: boolean }) {
  return (
    // Keyboard users close it with Esc, which <dialog> handles natively; the backdrop click is a mouse extra.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      id="shortcuts"
      aria-labelledby="shortcuts-title"
      // Click on the backdrop (the dialog element itself, outside its content) closes it.
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto w-[min(34rem,calc(100vw-2rem))] rounded-xl border bg-popover p-0 text-sm text-popover-foreground shadow-[0_12px_40px_-12px_rgb(0_0_0/0.35)] backdrop:bg-black/40"
    >
      <div className="relative max-h-[calc(100dvh-4rem)] space-y-4 overflow-y-auto overscroll-contain p-4">
        <header className="flex items-center gap-2">
          <Keyboard aria-hidden className="size-4 text-muted-foreground" />
          <h2 id="shortcuts-title" className="font-semibold">
            Shortcuts and colours
          </h2>
          <form method="dialog" className="ml-auto">
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </form>
        </header>

        <section aria-label="Keyboard shortcuts" className="space-y-2">
          <dl className={cn("grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1.5", !enabled && "opacity-50")}>
            {KEYS.map(([keys, what]) => (
              <div key={what} className="contents">
                <dt className="flex items-center gap-1">
                  {keys.map((k) => (k === "–" ? <span key={k}>–</span> : <Kbd key={k}>{k}</Kbd>))}
                </dt>
                <dd className="text-muted-foreground">{what}</dd>
              </div>
            ))}
          </dl>
          <label className="flex items-center gap-2 pt-1">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="size-4 accent-blue" />
            Single-key shortcuts
          </label>
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            Either way, <Kbd>⌘/Ctrl</Kbd>
            <Kbd>⇧</Kbd>
            <Kbd>D</Kbd> switches the theme and <Kbd>⌘/Ctrl</Kbd>
            <Kbd>K</Kbd> opens search.
          </p>
        </section>

        <section aria-labelledby="legend-title" className="space-y-2 border-t pt-4">
          <h3 id="legend-title" className="font-medium">
            What the colours mean
          </h3>
          <ul className="space-y-1.5">
            {LEGEND.map(([tone, label, meaning]) => (
              <li key={tone} className="flex items-start gap-2">
                <span data-tone={tone} className="w-14 shrink-0 font-semibold text-tone">
                  {label}
                </span>
                <span className="text-muted-foreground">{meaning}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="live-title" className="space-y-1 border-t pt-4">
          <h3 id="live-title" className="font-medium">
            How current it is
          </h3>
          <p className="text-muted-foreground">
            Repos with the GitHub App installed update within seconds. Others are checked every 2 minutes while a tab is open. Checks on PRs
            from forks, and older commit statuses, update on the next sync. Security alerts come from a scan that reruns once it's 15
            minutes old.
          </p>
        </section>
      </div>
    </dialog>
  );
}
