import { ChevronDown, Keyboard, LogOut, Menu, Search } from "lucide-react";

import { useInbox, useRateLimits, useSession } from "@/client/api";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { RateLimits } from "@/lib/github/inbox";
import { cn } from "@/lib/utils";
import type { Facets, Filters } from "@/lib/workbench";

import { Kbd } from "./chips";
import { openCommandBar } from "./command-bar";
import { overlay } from "./context";
import { PriorityMenu, RepoMenu } from "./filter-menus";
import { LiveStatus, NewVersion } from "./live";
import { RefreshButton } from "./refresh-button";
import { openShortcuts } from "./shortcuts";

/** `list`: the filters over it, once there is one. */
export function Header({ list }: { list?: { repos: string[]; filters: Filters; facets: Facets } }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 xl:gap-3 xl:pl-4">
      <Button variant="ghost" size="icon-sm" className="xl:hidden" aria-label="Repos and queues" onClick={() => overlay.set("rail")}>
        <Menu />
      </Button>
      <div className="flex min-w-0 items-center gap-2.5 xl:w-[calc(15rem-1rem)] xl:shrink-0">
        <img src="/favicon.svg" alt="" width={26} height={26} className="size-6.5 shrink-0 max-sm:hidden" />
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold max-sm:hidden">GitHub Triage</p>
            <Account />
          </div>
          <LiveStatus />
        </div>
      </div>
      <button
        type="button"
        onClick={openCommandBar}
        aria-label="Search, filter, or run a triage command"
        className="flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-md border bg-background px-2.5 text-[13px] text-muted-foreground hover:border-line-strong max-lg:ml-auto lg:max-w-md lg:flex-1"
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className={cn("hidden truncate lg:inline", list?.filters.q && "text-foreground")}>
          {list?.filters.q ?? "Search, filter, or triage command…"}
        </span>
        <Kbd className="ml-auto hidden shrink-0 lg:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</Kbd>
      </button>
      {list && (
        <div className="hidden items-center gap-2 lg:flex">
          <RepoMenu {...list} />
          <PriorityMenu filters={list.filters} />
        </div>
      )}
      <div className="flex shrink-0 items-center gap-1 lg:ml-auto">
        <ApiBudgets className="mr-2 hidden xl:grid" />
        <NewVersion />
        <RefreshButton />
        <ThemeToggle />
        <Button variant="ghost" size="icon-sm" aria-label="Keyboard shortcuts (?)" title="Keyboard shortcuts (?)" onClick={openShortcuts}>
          <Keyboard />
        </Button>
      </div>
    </header>
  );
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Who's signed in. Deployed, it opens a menu with Sign out; local mode has no session to end.
 * Shares the inbox query, so it costs nothing extra.
 */
function Account() {
  const { data: result } = useInbox();
  const { data: session } = useSession();
  if (!result?.ok) return null;
  const { viewer } = result.data;
  const pill = "inline-flex h-5 min-w-0 items-center gap-1 rounded-full border bg-background px-2 text-[11px] text-muted-foreground";
  const login = <span className="truncate">@{viewer.login}</span>;
  if (!session?.oauth) {
    return (
      <span title={`Signed in as @${viewer.login}`} className={pill}>
        {login}
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger aria-label={`Account @${viewer.login}`} className={cn(pill, "cursor-pointer hover:text-foreground")}>
        {login}
        <ChevronDown aria-hidden className="size-3 shrink-0" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 space-y-3">
        <div className="flex items-center gap-2">
          <img src={viewer.avatarUrl} alt="" width={32} height={32} className="size-8 rounded-full" />
          <div className="min-w-0 text-sm">
            <div className="text-xs text-muted-foreground">Signed in as</div>
            <div className="truncate font-medium">@{viewer.login}</div>
          </div>
        </div>
        {/* A plain form post to the Worker: POST so a prefetch can't sign you out. */}
        <form action="/auth/logout" method="post">
          <Button type="submit" variant="outline" size="sm" className="w-full">
            <LogOut data-icon="inline-start" /> Sign out
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

type Budget = RateLimits["rest"];
const isLow = (b: Budget) => b.remaining < b.limit * 0.1;

export function ApiBudgets({ className }: { className?: string }) {
  const { data: result } = useRateLimits();
  if (!result?.ok) return null;
  return (
    <dl className={cn("grid grid-cols-[auto_auto_3rem] items-center gap-x-2 text-[11px] leading-4 text-muted-foreground", className)}>
      <BudgetLine name="GraphQL" hint="pull requests, issues and branches" budget={result.data.graphql} />
      <BudgetLine name="REST" hint="security scans and the inspector" budget={result.data.rest} />
    </dl>
  );
}

function BudgetLine({ name, hint, budget }: { name: string; hint: string; budget: Budget }) {
  const { remaining, limit, resetAt } = budget;
  const title = `${name} API (${hint}): ${remaining.toLocaleString()} of ${limit.toLocaleString()} left this hour. Resets ${new Date(resetAt).toLocaleTimeString()}.`;
  return (
    <div className="contents" title={title}>
      <dt title={title}>{name}</dt>
      <dd title={title} className={cn("text-right font-mono tabular-nums", isLow(budget) && "text-destructive")}>
        <span className={cn(!isLow(budget) && "text-foreground")}>{remaining.toLocaleString("en-US")}</span>/{limit.toLocaleString("en-US")}
      </dd>
      <dd aria-hidden className="h-1 overflow-hidden rounded-full bg-muted">
        <span
          className={cn("block h-full rounded-full", isLow(budget) ? "bg-crimson" : "bg-muted-foreground")}
          style={{ width: `${limit ? (remaining / limit) * 100 : 0}%` }}
        />
      </dd>
    </div>
  );
}

/** Which budgets are nearly gone, for the warning over the list. */
export function useLowBudgets(): { name: string; budget: Budget }[] {
  const { data } = useRateLimits();
  if (!data?.ok) return [];
  return [
    { name: "GraphQL", budget: data.data.graphql },
    { name: "REST", budget: data.data.rest },
  ].filter(({ budget }) => isLow(budget));
}
