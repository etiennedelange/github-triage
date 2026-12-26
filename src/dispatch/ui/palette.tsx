// The command palette: go somewhere, switch workspace, filter, or find anything by name.

import { cn } from "cn";
import { Bookmark, Book, CornerDownLeft, Filter, GitBranch, type LucideIcon, Navigation, RefreshCw, Search, Settings } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";

import { go, PAGES, type Page } from "../route";
import { openDetail, openItem, paletteOpen, recent, scope, settingsOpen, sync, useView, workspaces } from "../state";
import { KIND_ICON, numberOf } from "./rows";

type Command = { id: string; group: string; label: string; hint?: string; icon: LucideIcon; words?: string; run: () => void };

function useCommands(q: string): Command[] {
  const { data, items } = useView();
  const spaces = workspaces.useValue();
  const chosen = scope.useValue();
  const last = recent.useValue();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const item = (i: (typeof items)[number], group: string): Command => {
    const number = numberOf(i);
    return {
      id: `${group}-${i.id}`,
      group,
      label: number === undefined ? i.title : `${i.title} #${number}`,
      hint: i.repo,
      icon: KIND_ICON[i.kind],
      words: i.search,
      run: () => openItem(i.id),
    };
  };
  const base: Command[] = [
    ...last.flatMap((id) => items.filter((i) => i.id === id)).map((i) => item(i, "Recent")),
    ...(Object.keys(PAGES) as Page[]).map((p): Command => ({ id: p, group: "Go to", label: PAGES[p], icon: Navigation, run: () => go(p) })),
    ...spaces.all.map((w): Command => ({
      id: w.id,
      group: "Workspaces",
      label: w.name,
      hint: w.id === spaces.active ? "Current" : undefined,
      icon: Bookmark,
      words: "workspace switch",
      run: () => {
        workspaces.set((s) => ({ ...s, active: w.id }));
        go("workbench");
      },
    })),
    { id: "f1", group: "Filters", label: "Show security alerts", icon: Filter, words: "critical", run: () => go("inbox-security") },
    { id: "f2", group: "Filters", label: "Show pull requests with failing checks", icon: Filter, run: () => go("inbox-failing") },
    { id: "f3", group: "Filters", label: "Show reviews requested from me", icon: Filter, run: () => go("inbox-reviews") },
    { id: "f4", group: "Filters", label: "Show what’s ready to merge", icon: Filter, run: () => go("inbox-ready") },
    ...(chosen.length ? [{ id: "f5", group: "Filters", label: "Show all repositories", icon: Filter, run: () => scope.set([]) }] : []),
    { id: "sync", group: "Actions", label: "Sync now", icon: RefreshCw, words: "refresh", run: () => void sync() },
    { id: "settings", group: "Actions", label: "Settings", icon: Settings, words: "demo states reset", run: () => settingsOpen.set(true) },
  ];
  if (!words.length) return base;
  const found: Command[] = [
    ...data.repos.map((r): Command => ({
      id: r.id,
      group: "Repositories",
      label: r.id,
      icon: Book,
      run: () => openDetail({ type: "repo", id: r.id }),
    })),
    ...items.filter((i) => i.kind === "pr").map((i) => item(i, "Pull requests")),
    ...items.filter((i) => i.kind === "issue").map((i) => item(i, "Issues")),
    ...items.filter((i) => i.kind === "alert").map((i) => item(i, "Alerts")),
    ...data.branches.map((b): Command => ({
      id: `${b.repo}:${b.name}`,
      group: "Branches",
      label: b.name,
      hint: b.repo,
      icon: GitBranch,
      run: () => openDetail({ type: "branch", id: `${b.repo}:${b.name}` }),
    })),
  ];
  return [...base.filter((c) => c.group !== "Recent"), ...found].filter((c) => {
    const text = `${c.label} ${c.hint ?? ""} ${c.words ?? ""} ${c.group}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

function PaletteBody() {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const commands = useCommands(q);
  const current = Math.min(at, commands.length - 1);
  const run = (c?: Command) => {
    if (!c) return;
    paletteOpen.set(false);
    c.run();
  };
  useEffect(() => {
    document.getElementById(`command-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <>
      <Dialog.Title className="sr-only">Search and quick actions</Dialog.Title>
      <div className="flex items-center gap-3 border-b px-4">
        <Search aria-hidden className="size-[18px] text-soft" />
        <input
          role="combobox"
          aria-expanded="true"
          aria-controls="commands"
          aria-activedescendant={commands.length ? `command-${current}` : undefined}
          aria-label="Search or run a command"
          placeholder="Search repositories, pull requests, issues, alerts and branches"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              run(commands[current]);
            }
            const to = { ArrowDown: current + 1, ArrowUp: current - 1, Home: 0, End: commands.length - 1 }[e.key];
            if (to === undefined || !commands.length) return;
            e.preventDefault();
            setAt((to + commands.length) % commands.length);
          }}
          className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-faint"
        />
        <kbd className="font-mono text-[11px] text-faint">Esc</kbd>
      </div>
      <div id="commands" role="listbox" aria-label="Results" className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5">
        {commands.map((c, i) => {
          const Icon = c.icon;
          return (
            <div key={`${c.group}-${c.id}`} role="presentation">
              {commands[i - 1]?.group !== c.group && (
                <p role="presentation" className="px-3 pt-3 pb-1 text-xs text-faint">
                  {c.group}
                </p>
              )}
              {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- the input handles the keys */}
              <div
                id={`command-${i}`}
                role="option"
                tabIndex={-1}
                aria-selected={i === current}
                onClick={() => run(c)}
                onPointerMove={() => i !== current && setAt(i)}
                className={cn(
                  "flex min-h-9 items-center gap-3 rounded-md px-3 py-1.5 pointer-coarse:min-h-11",
                  i === current && "bg-raised",
                )}
              >
                <Icon aria-hidden className="size-4 shrink-0 text-soft" strokeWidth={1.75} />
                <span className="min-w-0 flex-1 truncate">{c.label}</span>
                {c.hint && <span className="hidden font-mono text-xs text-faint sm:block">{c.hint}</span>}
                {i === current && <CornerDownLeft aria-hidden className="size-3.5 text-soft" />}
              </div>
            </div>
          );
        })}
      </div>
      {!commands.length && (
        <p className="px-5 pb-6 text-soft">Nothing matches “{q}”. Try a repository, a number such as 412, or a page such as Security.</p>
      )}
    </>
  );
}

export function Palette() {
  const open = paletteOpen.useValue();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return;
      e.preventDefault();
      paletteOpen.set((o) => !o);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <Dialog.Root open={open} onOpenChange={paletteOpen.set}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-50 w-[40rem] max-w-[calc(100vw-1.5rem)] -translate-x-1/2 overflow-hidden rounded-lg border border-rule-strong bg-surface shadow-2xl shadow-black/50"
        >
          <PaletteBody />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
