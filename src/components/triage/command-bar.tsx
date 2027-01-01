import { Search } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { SNOOZES } from "@/client/marks";
import { sync } from "@/client/sync";
import { CHANGES, filterHref, HEALTH, navigate, setFilters } from "@/client/url";
import { repoLabel, search, type Entry } from "@/lib/search";
import { updateCandidates } from "@/lib/updates";
import { cn } from "@/lib/utils";
import { QUEUES, RAIL_QUEUES, type Filters, type WorkItem } from "@/lib/workbench";

import { useWorkbench } from "./context";
import { openDialog } from "./dialogs-store";
import { snooze } from "./inspector";
import { itemActions } from "./item-actions";
import { startTour } from "./tour";

type Command = Entry & { kind: string; run: () => void };

const open = (url: string) => window.open(url, "_blank", "noreferrer");

export function openCommandBar() {
  const dialog = document.querySelector<HTMLDialogElement>("dialog#command-bar");
  if (dialog && !dialog.open) dialog.showModal();
}

const KIND: Record<WorkItem["kind"], string> = { pr: "Pull request", issue: "Issue", alert: "Alert", branch: "Branch", event: "Activity" };

/** Acts on the selected item, switches queue or repo, filters the list, or finds anything in it. */
export function CommandBar({ filters, repos }: { filters: Filters; repos: string[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const workbench = useWorkbench();
  const { active, items, jump, viewer } = workbench;

  const updates = updateCandidates(items.values());

  const commands: Command[] = [
    ...(active
      ? [
          ...itemActions(active, workbench).map((a) => ({
            id: `act ${a.id}`,
            kind: "Selected",
            title: a.label,
            detail: "run action",
            repo: active.title,
            run: () => (a.run ? a.run() : open(a.href)),
          })),
          { id: "act open", kind: "Selected", title: "Open on GitHub", detail: "", repo: active.title, run: () => open(active.url) },
          ...(active.kind !== "event" && !active.mark
            ? SNOOZES.map((s) => ({
                id: `snooze ${s.label}`,
                kind: "Selected",
                title: `Snooze ${s.label[0].toLowerCase()}${s.label.slice(1)}`,
                detail: "remind later",
                repo: active.title,
                run: () => snooze(active, s.until()),
              }))
            : []),
        ]
      : []),
    ...(updates.length
      ? [
          {
            id: "updates",
            kind: "Action",
            title: "Safe updates",
            detail: "merge dependabot bots",
            run: () => openDialog({ type: "updates", items: updates }),
          },
        ]
      : []),
    { id: "inbox", kind: "Queue", title: "Triage inbox", detail: "all queues home", run: () => void navigate("/") },
    { id: "health", kind: "Page", title: "Health", detail: "overall score history", run: () => void navigate(HEALTH) },
    { id: "changes", kind: "Page", title: "What changed", detail: "summary recap merged security", run: () => void navigate(CHANGES) },
    ...RAIL_QUEUES.map((queue) => ({
      id: `queue ${queue}`,
      kind: "Queue",
      title: QUEUES[queue].label,
      detail: QUEUES[queue].title,
      run: () => void navigate(filterHref({ queue })),
    })),
    {
      id: "all",
      kind: "Filter",
      title: filters.all ? "Show only what needs action" : "Show everything",
      detail: "action required",
      run: () => setFilters({ all: !filters.all, queue: undefined }),
    },
    {
      id: "bots",
      kind: "Filter",
      title: filters.hideBots ? "Show bots" : "Hide bots",
      detail: "dependabot",
      run: () => setFilters({ hideBots: !filters.hideBots }),
    },
    { id: "refresh", kind: "Run", title: "Sync with GitHub", detail: "reload refresh update", run: () => void sync() },
    { id: "tour", kind: "Run", title: "Take the tour", detail: "help guide tutorial", run: startTour },
    ...repos.map((repo) => ({
      id: repo,
      kind: "Repo",
      title: repoLabel(repo, viewer),
      detail: repo,
      run: () => setFilters({ repo, queue: undefined }),
    })),
    ...[...items.values()].map((i) => ({
      id: i.id,
      kind: KIND[i.kind],
      title: i.title,
      detail: i.text,
      repo: i.repo && repoLabel(i.repo, viewer),
      run: () => jump(i.id),
    })),
  ];
  const typed = query.trim();
  const results = search(commands, typed);
  if (typed) {
    results.push({ id: "filter", kind: "Filter", title: `Filter the list by "${typed}"`, detail: "", run: () => setFilters({ q: typed }) });
    results.push({
      id: "github",
      kind: "GitHub",
      title: `Search GitHub for "${typed}"`,
      detail: "",
      run: () => open(`https://github.com/search?type=issues&q=${encodeURIComponent(typed)}`),
    });
  }
  const at = Math.min(picked, results.length - 1);

  const choose = (command: Command | undefined) => {
    if (!command) return;
    dialog.current?.close();
    command.run();
  };
  const move = (to: number) => {
    const next = (to + results.length) % results.length;
    setPicked(next);
    document.getElementById(`command-${next}`)?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(at + 1),
      ArrowUp: () => move(at - 1),
      Enter: () => choose(results[at]),
    };
    if (!keys[e.key] || e.nativeEvent.isComposing) return;
    e.preventDefault();
    keys[e.key]();
  };

  return (
    // Keyboard users close it with Esc, which <dialog> handles natively; the backdrop click is a mouse extra.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      id="command-bar"
      aria-label="Search"
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      onClose={() => {
        setQuery("");
        setPicked(0);
      }}
      className="mx-auto mt-[12vh] w-[min(40rem,calc(100vw-2rem))] rounded-xl border bg-popover p-0 text-sm text-popover-foreground shadow-[0_12px_40px_-12px_rgb(0_0_0/0.35)] backdrop:bg-black/40"
    >
      <div className="flex items-center gap-2.5 border-b px-3.5">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          // The dialog moves focus here when it opens.
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="commands"
          aria-activedescendant={results.length ? `command-${at}` : undefined}
          aria-label="Search, filter, or run a command…"
          placeholder="Search, filter, or run a command…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(0);
          }}
          onKeyDown={onKeyDown}
          className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none! placeholder:text-muted-foreground"
        />
      </div>
      <div id="commands" role="listbox" aria-label="Results" className="relative max-h-[50vh] overflow-y-auto overscroll-contain p-1.5">
        {results.map((c, i) => (
          // The input keeps focus and handles the keys; aria-activedescendant points here.
          // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/interactive-supports-focus
          <div
            key={c.id}
            id={`command-${i}`}
            role="option"
            aria-selected={i === at}
            onClick={() => choose(c)}
            onMouseMove={() => i !== at && setPicked(i)}
            className={cn("flex min-h-8 cursor-pointer items-center gap-x-3 rounded-md px-2", i === at && "bg-muted")}
          >
            <span className="w-22 shrink-0 text-xs text-muted-foreground">{c.kind}</span>
            <span className="min-w-0 flex-1 truncate">{c.title}</span>
            {c.repo && <span className="max-w-56 shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">{c.repo}</span>}
          </div>
        ))}
      </div>
    </dialog>
  );
}
