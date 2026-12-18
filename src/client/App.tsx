import { useSession } from "@/client/api";
import { ThemeToggle } from "@/components/theme-toggle";
import { Account, ApiBudgets, Dashboard } from "@/components/triage/dashboard";
import { LiveAnnouncer, LiveStatus, NewVersion } from "@/components/triage/live";
import { GardenClaudeToggle } from "@/components/triage/garden";
import { NotificationsToggle } from "@/components/triage/notifications";
import { FxToggle, RefreshButton } from "@/components/triage/refresh-button";
import { RefreshFx } from "@/components/triage/refresh-fx";
import { openShortcuts, Shortcuts } from "@/components/triage/shortcuts";

export function App() {
  return (
    <RefreshFx>
      {/* At least a screen tall, so the status bar sits at the bottom even when the board is short. */}
      <div className="mx-auto flex min-h-dvh max-w-[1440px] flex-col gap-3 px-4 pt-4">
        <a
          href="#garden"
          className="sr-only rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-50"
        >
          Skip to the garden
        </a>
        <header className="flex items-center gap-2">
          <h1 aria-label="GitHub Triage" className="wordmark text-[28px] leading-none whitespace-nowrap">
            triage<span>.</span>
          </h1>
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <NewVersion />
            <LiveStatus />
            <RefreshButton />
            <ThemeToggle />
            <Account />
          </div>
        </header>
        <DemoNote />
        <main className="flex-1">
          <Dashboard />
        </main>
        {/* A status bar: preferences and diagnostics, always in reach but never what you came to look at.
            Sticky, so it stays pinned to the bottom of the screen while the board scrolls under it. */}
        <footer className="sticky bottom-0 z-10 -mx-4 flex h-8 items-center gap-x-4 overflow-x-auto border-t bg-background px-4 font-label text-xs whitespace-nowrap text-muted-foreground">
          <button type="button" onClick={openShortcuts} className="-my-1 py-1 hover:text-foreground">
            Shortcuts and colours{" "}
            <kbd className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded border bg-muted px-1 font-mono text-[10px] text-foreground">
              ?
            </kbd>
          </button>
          <FxToggle />
          <NotificationsToggle />
          <GardenClaudeToggle />
          {/* No room on phones; the context line still shows a budget once it runs low. */}
          <span className="ml-auto hidden sm:inline">
            <ApiBudgets />
          </span>
        </footer>
      </div>
      <Shortcuts />
      <LiveAnnouncer />
    </RefreshFx>
  );
}

/** On a preview deploy: say plainly that everything here is made up. */
function DemoNote() {
  const session = useSession();
  if (!session.data?.demo) return null;
  return (
    <p className="sketch-card mt-3 px-4 py-2 font-label text-sm text-muted-foreground">
      <strong className="text-foreground">Demo.</strong> The repos, people and Claude's notes here are made up; nothing here reads or writes
      GitHub, and no real Claude is asked.
    </p>
  );
}
