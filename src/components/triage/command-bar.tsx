import { Search } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { boardHref, navigate } from "@/client/url";
import { allTasks, laterItems, type Board, type RepoLoad } from "@/lib/board";
import { search, type Entry } from "@/lib/search";
import { cn } from "@/lib/utils";

import { useRefreshFx } from "./refresh-fx";

type Command = Entry & { kind: string; run: () => void };

const open = (url: string) => window.open(url, "_blank", "noreferrer");

export function openCommandBar() {
  const dialog = document.querySelector<HTMLDialogElement>("dialog#command-bar");
  if (dialog && !dialog.open) dialog.showModal();
}

/** In the header, for anyone who doesn't know about the shortcut. */
export function CommandButton() {
  return (
    <button
      type="button"
      onClick={openCommandBar}
      aria-label="Search repos, pull requests, issues and alerts"
      className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground lg:w-64"
    >
      <Search aria-hidden className="size-4" />
      <span className="hidden lg:inline">Search</span>
      <kbd className="ml-auto hidden font-mono text-[11px] lg:inline">/</kbd>
    </button>
  );
}

/** Finds anything on the board, jumps to a repo, or runs a command. Whatever you typed can go to GitHub's search too. */
export function CommandBar({ board, loads }: { board: Board; loads: RepoLoad[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const { run: refresh, pending } = useRefreshFx();

  const commands: Command[] = [
    { id: "todo", kind: "Go to", title: "To do", detail: "view", run: () => navigate(boardHref()) },
    { id: "repos", kind: "Go to", title: "By repo", detail: "view", run: () => navigate(boardHref({ view: "repos" })) },
    { id: "refresh", kind: "Run", title: "Refresh from GitHub", detail: "reload update", run: () => !pending && refresh() },
    ...loads.map(({ repo }) => ({ id: repo, kind: "Repo", title: repo, detail: "", run: () => navigate(boardHref({ repo })) })),
    ...allTasks(board).map((t) => ({
      id: `now ${t.url}`,
      kind: t.kind === "pr" ? "Pull request" : t.kind === "issue" ? "Issue" : "Alert",
      title: t.title,
      detail: t.kind === "alert" ? t.reason : `#${t.item.number} ${t.item.author} ${t.reason}`,
      repo: t.repo,
      run: () => open(t.url),
    })),
    ...laterItems(board).map((i) => ({
      id: `later ${i.url}`,
      kind: "severity" in i ? "Alert" : i.kind === "pr" ? "Pull request" : "Issue",
      title: i.title,
      detail: "severity" in i ? i.severity : `#${i.number} ${i.author}`,
      repo: i.repo,
      run: () => open(i.url),
    })),
    ...board.later.branches.map((b) => ({
      id: `branch ${b.url}`,
      kind: "Branch",
      title: b.name,
      detail: b.author,
      repo: b.repo,
      run: () => open(b.url),
    })),
  ];
  const typed = query.trim();
  const results = search(commands, typed);
  if (typed) {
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
          aria-label="Search repos, pull requests, issues and alerts"
          placeholder="Search repos, pull requests, issues and alerts"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPicked(0);
          }}
          onKeyDown={onKeyDown}
          className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none! placeholder:text-muted-foreground"
        />
      </div>
      <div id="commands" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-1.5">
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
            {c.repo && <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">{c.repo}</span>}
          </div>
        ))}
      </div>
    </dialog>
  );
}
