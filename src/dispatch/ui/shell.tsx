// The frame around every page: navigation, masthead, connection status and notices.

import { cn } from "cn";
import {
  Activity,
  Bell,
  Book,
  Briefcase,
  ChevronDown,
  Home,
  Inbox,
  LayoutGrid,
  type LucideIcon,
  Menu as MenuIcon,
  MessageSquareText,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  X,
} from "lucide-react";
import { Dialog, Popover } from "radix-ui";
import { useState } from "react";

import { relativeAge } from "@/lib/triage";

import { inboxItems, isMine, isReview, plural, signals } from "../domain/triage";
import { activeWorkspace } from "../domain/workspaces";
import { go, PAGES, useRoute, type Page } from "../route";
import {
  github,
  lastSync,
  marks as markStore,
  paletteOpen,
  scenario,
  scope,
  seen,
  settingsOpen,
  sync,
  syncing,
  useView,
  workspaces,
} from "../state";
import { Contours, Moon, moonName, moonPhase } from "./moon";
import { ActivityRow } from "./panels";
import {
  Avatar,
  Button,
  Dot,
  Empty,
  IconButton,
  MenuCheck,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuLine,
  MenuRoot,
  MenuTrigger,
} from "./primitives";
import { newWorkspace } from "./workspace-dialog";

const ICONS: Record<Page, LucideIcon> = {
  home: Home,
  workbench: LayoutGrid,
  inbox: Inbox,
  reviews: MessageSquareText,
  "my-work": Briefcase,
  security: Shield,
  repositories: Book,
  activity: Activity,
};
export const KEY = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘" : "Ctrl";

const Mark = () => (
  <svg aria-hidden viewBox="0 0 32 32" className="size-8 shrink-0">
    <path d="M7 5h8a11 11 0 0 1 0 22H7z" fill="none" stroke="var(--color-ink)" strokeWidth="2.2" />
    <path d="M7 11h8M7 16h10M7 21h8" stroke="var(--color-ink)" strokeWidth="1.4" />
    <circle cx="28" cy="16" r="2.6" fill="var(--color-orange)" />
  </svg>
);

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { page } = useRoute();
  const { active, marks, now, loading, data } = useView();
  const spaces = workspaces.useValue();
  const counts: Partial<Record<Page, number>> = loading
    ? {}
    : {
        inbox: inboxItems(active, "all", marks, now).length,
        reviews: active.filter(isReview).length,
        "my-work": active.filter(isMine).length,
        security: data.alerts ? active.filter((i) => i.kind === "alert").length : undefined,
      };
  return (
    <>
      <ul className="flex flex-col gap-0.5">
        {(Object.keys(PAGES) as Page[]).map((p) => {
          const Icon = ICONS[p];
          const here = p === page;
          return (
            <li key={p}>
              <a
                href={`#${p}`}
                onClick={onNavigate}
                aria-current={here ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-3 rounded-md border border-transparent px-3 text-soft transition-colors hover:text-ink pointer-coarse:h-11",
                  here && "border-orange/45 bg-orange/10 text-ink",
                )}
              >
                <Icon aria-hidden className={cn("size-[17px]", here && "text-orange")} strokeWidth={1.75} />
                {PAGES[p]}
                {Boolean(counts[p]) && <span className="ml-auto font-mono text-xs">{counts[p]}</span>}
              </a>
            </li>
          );
        })}
      </ul>
      <h2 className="mt-7 mb-1 border-t px-3 pt-5 text-xs text-faint">Workspaces</h2>
      <ul>
        {spaces.all.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              aria-pressed={w.id === spaces.active}
              onClick={() => {
                workspaces.set((s) => ({ ...s, active: w.id }));
                go("workbench");
                onNavigate?.();
              }}
              className="flex h-8 w-full items-center gap-3 rounded-md px-3 text-left text-soft hover:text-ink aria-pressed:text-ink pointer-coarse:h-11"
            >
              <span
                className={cn(
                  "ml-1 size-2 shrink-0 rounded-full border border-rule-strong",
                  w.id === spaces.active && "border-orange bg-orange",
                )}
              />
              <span className="truncate">{w.name}</span>
            </button>
          </li>
        ))}
        <li>
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              newWorkspace();
            }}
            className="flex h-8 w-full items-center gap-2.5 rounded-md px-3 text-soft hover:text-ink pointer-coarse:h-11"
          >
            <Plus aria-hidden className="size-4" /> New workspace
          </button>
        </li>
      </ul>
    </>
  );
}

const Brand = () => (
  <a href="#home" className="flex items-center gap-3 font-serif text-[19px] leading-[1.05] tracking-[-0.01em]">
    <Mark />
    <span>
      GitHub <span className="block font-semibold">Dispatch</span>
    </span>
  </a>
);

export function Sidebar() {
  return (
    <nav aria-label="Main" className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col overflow-y-auto border-r px-3 py-6 lg:flex">
      <div className="mb-8 px-2">
        <Brand />
      </div>
      <NavLinks />
      <div className="mt-auto flex items-center justify-between pt-6">
        <button
          type="button"
          onClick={() => paletteOpen.set(true)}
          className="flex h-9 items-center gap-2 rounded-md px-2 text-[13px] text-soft hover:text-ink"
        >
          <kbd className="rounded border border-rule-strong px-1.5 py-0.5 font-mono text-[11px] whitespace-nowrap">{KEY} K</kbd>{" "}
          <span className="whitespace-nowrap">Quick actions</span>
        </button>
        <IconButton icon={Settings} label="Settings" onClick={() => settingsOpen.set(true)} />
      </div>
    </nav>
  );
}

function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <IconButton icon={MenuIcon} label="Menu" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto border-r bg-canvas px-3 py-5 data-open:animate-in data-open:slide-in-from-left"
        >
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <div className="mb-6 flex items-center justify-between px-2">
            <Brand />
            <Dialog.Close asChild>
              <IconButton icon={X} label="Close menu" />
            </Dialog.Close>
          </div>
          <NavLinks onNavigate={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ScopePicker() {
  const all = github.useValue().repos;
  const chosen = scope.useValue();
  const label =
    chosen.length === 0
      ? plural(all.length, "repository", "repositories")
      : chosen.length === 1
        ? chosen[0]
        : `${chosen.length} of ${all.length} repositories`;
  return (
    <MenuRoot>
      <MenuTrigger
        className={cn(
          "inline-flex min-h-6 max-w-full items-center gap-1 rounded-sm text-soft hover:text-ink pointer-coarse:min-h-11",
          chosen.length > 0 && "text-orange hover:text-orange",
        )}
      >
        <span className={cn("truncate", chosen.length === 1 && "font-mono text-xs")}>{label}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0" />
        <span className="sr-only">Choose repositories</span>
      </MenuTrigger>
      <MenuContent align="start">
        <MenuLabel>Show only</MenuLabel>
        {all.map((r) => (
          <MenuCheck
            key={r.id}
            checked={chosen.includes(r.id)}
            onCheckedChange={(on) => scope.set((s) => (on ? [...s, r.id] : s.filter((id) => id !== r.id)))}
          >
            <span className="font-mono text-[13px]">{r.id}</span>
          </MenuCheck>
        ))}
        <MenuLine />
        <MenuItem disabled={!chosen.length} onSelect={() => scope.set([])}>
          Show all repositories
        </MenuItem>
      </MenuContent>
    </MenuRoot>
  );
}

function ConnectionStatus() {
  const state = scenario.useValue();
  const busy = syncing.useValue();
  const synced = lastSync.useValue();
  const { now } = useView();
  const age = relativeAge(new Date(synced).toISOString(), Math.max(now, synced));
  const [label, tone] = busy
    ? (["Syncing", "violet"] as const)
    : ({
        live: ["Connected", "green"],
        quiet: ["Connected", "green"],
        partial: ["Partly synced", "amber"],
        loading: ["Loading", "violet"],
        stale: ["Out of date", "amber"],
        error: ["Sync failed", "red"],
        offline: ["Disconnected", "red"],
      }[state] as [string, "green" | "amber" | "violet" | "red"]);
  return (
    <div className="flex min-w-0 flex-col items-start text-[13px]">
      <span role="status" className="flex items-center gap-2 font-medium">
        <Dot tone={tone} />
        {label}
      </span>
      <ScopePicker />
      <button
        type="button"
        onClick={() => void sync()}
        disabled={busy}
        className="inline-flex min-h-6 items-center gap-1.5 rounded-sm text-soft hover:text-ink pointer-coarse:min-h-11"
      >
        <RefreshCw aria-hidden className={cn("size-3.5", busy && "animate-spin")} />
        {state === "loading" ? "Not synced yet" : `Synced ${now - synced < 60_000 ? "just now" : `${age} ago`}`}
        <span className="sr-only">, sync again</span>
      </button>
    </div>
  );
}

function Notifications() {
  const { data, loading } = useView();
  const read = seen.useValue();
  // Stars never ring the bell.
  const fresh = loading ? [] : signals(data.activity).filter((e) => e.kind !== "star" && !read.includes(e.id));
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <span className="relative inline-flex">
          <IconButton icon={Bell} label={fresh.length ? `Notifications, ${fresh.length} new` : "Notifications"} />
          {fresh.length > 0 && <Dot tone="orange" className="pointer-events-none absolute top-1 right-1" />}
        </span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 max-h-[70vh] w-96 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-rule-strong bg-surface px-4 py-3 shadow-xl shadow-black/40"
        >
          <div className="flex items-center justify-between border-b pb-2">
            <h2 className="font-serif text-lg font-semibold">New since you last looked</h2>
            {fresh.length > 0 && (
              <button
                type="button"
                className="text-[13px] text-soft underline underline-offset-4 hover:text-ink"
                onClick={() => seen.set((s) => [...new Set([...s, ...data.activity.map((e) => e.id)])])}
              >
                Mark all as read
              </button>
            )}
          </div>
          {fresh.length ? (
            <ul>
              {fresh.map((e) => (
                <ActivityRow key={e.id} event={e} withRepo />
              ))}
            </ul>
          ) : (
            <Empty title="You’re up to date">Failures, reviews, alerts and assignments show up here.</Empty>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function UserMenu() {
  const viewer = github.useValue().viewer;
  return (
    <MenuRoot>
      <MenuTrigger aria-label="Your menu" className="rounded-full">
        <Avatar login={viewer} className="hover:border-soft" />
      </MenuTrigger>
      <MenuContent>
        <MenuLabel>Demo account, not signed in to GitHub</MenuLabel>
        <MenuItem onSelect={() => go("my-work")}>My work</MenuItem>
        <MenuItem onSelect={() => go("inbox-snoozed")}>Snoozed items</MenuItem>
        <MenuItem onSelect={() => go("inbox-done")}>Reviewed and dismissed</MenuItem>
        <MenuLine />
        <MenuItem onSelect={() => settingsOpen.set(true)}>Settings</MenuItem>
      </MenuContent>
    </MenuRoot>
  );
}

const Tools = () => (
  <div className="flex shrink-0 items-center gap-1">
    <IconButton icon={Search} label={`Search (${KEY} K)`} onClick={() => paletteOpen.set(true)} />
    <Notifications />
    <span className="ml-1.5 inline-flex">
      <UserMenu />
    </span>
  </div>
);

export const TopBar = () => (
  <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-canvas px-4 lg:hidden">
    <div className="flex items-center gap-2">
      <MobileNav />
      <span className="font-serif text-lg font-semibold">GitHub Dispatch</span>
    </div>
    <Tools />
  </div>
);

export function Masthead({ page }: { page: Page }) {
  const { now } = useView();
  const day = new Date(now);
  const title = page === "home" ? "The Daily Dispatch" : page === "workbench" ? activeWorkspace(workspaces.useValue()).name : PAGES[page];
  const home = page === "home";
  return (
    <header
      className={cn(
        "relative isolate flex flex-wrap items-center gap-x-10 gap-y-4 overflow-hidden border-b px-4 py-5 sm:px-7",
        "lg:flex-nowrap lg:gap-x-6",
        home && "lg:h-40 lg:py-0",
      )}
    >
      {home && (
        <Contours className="pointer-events-none absolute inset-y-0 left-1/2 -z-10 hidden h-full w-[60%] -translate-x-[38%] md:block" />
      )}
      <div className="min-w-0">
        <h1 className={cn("headline", home ? "text-[clamp(2.6rem,0.6rem+3.35vw,4.1rem)] lg:whitespace-nowrap" : "text-[2.4rem]")}>
          {title}
        </h1>
        {home && (
          <div className="relative mt-1.5">
            <p className="text-[15px] text-soft">What happened in your repositories, and what needs you today.</p>
          </div>
        )}
      </div>
      {home && (
        <div className="mx-auto hidden shrink-0 min-[1360px]:block">
          <Moon now={now} className="size-[116px]" />
        </div>
      )}
      <div className={cn("flex shrink-0 items-center gap-5", !home && "lg:ml-auto", home && "lg:ml-auto min-[1360px]:ml-0")}>
        {home && (
          <p className="border-r pr-5 text-[13px] lg:max-xl:hidden text-soft">
            {day.toLocaleDateString("en-GB", { weekday: "long" })}
            <span className="block font-serif text-[22px] leading-tight font-semibold whitespace-nowrap text-ink">
              {day.toLocaleDateString("en-GB", { day: "numeric", month: "long" })}
            </span>
            <span className="hidden xl:inline">{moonName(moonPhase(now))}</span>
            <span className="xl:hidden">{day.getFullYear()}</span>
          </p>
        )}
        <ConnectionStatus />
      </div>
      <div className="hidden self-start lg:block lg:self-center">
        <Tools />
      </div>
    </header>
  );
}

/** Says what's wrong with the data and what to do about it. */
export function Notice() {
  const state = scenario.useValue();
  const busy = syncing.useValue();
  const text = {
    stale: ["This may be out of date.", "The last sync was 3 hours ago. Sync before you act on it.", "Sync now"],
    error: [
      "The last sync failed.",
      "GitHub’s rate limit was reached and resets in 18 minutes. You’re seeing what was saved 48 minutes ago.",
      "Try again",
    ],
    offline: [
      "Disconnected from GitHub.",
      "Access was revoked. You can read what was saved yesterday, but nothing on GitHub can be changed until you reconnect.",
      "Reconnect",
    ],
    partial: [
      "Security alerts couldn’t be checked.",
      "The token isn’t allowed to read them. Everything else is up to date.",
      "Check again",
    ],
  }[state as string];
  if (!text) return null;
  const [title, body, action] = text;
  const tone = state === "stale" || state === "partial" ? "amber" : "red";
  return (
    <div role="alert" data-tone={tone} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-tone/8 px-4 py-2.5 sm:px-7">
      <Dot tone={tone} />
      <p className="min-w-60 flex-1">
        <strong className="font-medium">{title}</strong> <span className="text-soft">{body}</span>
      </p>
      <Button onClick={() => void sync()} disabled={busy} className="h-8">
        {busy ? "Syncing" : action}
      </Button>
    </div>
  );
}

/** Always visible: nobody should take the fixtures for their own repositories. */
export function DemoLine() {
  const marked = Object.keys(markStore.useValue()).length;
  return (
    <footer className="flex flex-wrap gap-x-6 gap-y-1 border-t px-4 py-4 text-xs text-soft sm:px-7">
      <span>Demo data. These repositories, people and alerts are made up, and nothing here reaches GitHub.</span>
      {marked > 0 && (
        <button type="button" className="underline underline-offset-4 hover:text-ink" onClick={() => settingsOpen.set(true)}>
          {plural(marked, "item")} marked in this browser
        </button>
      )}
    </footer>
  );
}
