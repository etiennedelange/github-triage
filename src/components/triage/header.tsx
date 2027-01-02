import { Compass, Keyboard, LogOut, PanelLeft, Search } from "lucide-react";

import { useInbox, useRateLimits, useSession } from "@/client/api";
import { AppLink, HEALTH } from "@/client/url";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { RateLimits } from "@/lib/github/inbox";
import { rating } from "@/lib/score";
import { SOURCE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

import { Kbd } from "./chips";
import { openCommandBar } from "./command-bar";
import { toggleRail } from "./context";
import { LiveStatus, NewVersion, SyncButton } from "./live";
import { openShortcuts } from "./shortcuts";
import { startTour } from "./tour";
import { Logo, useMood, useTabIcon } from "./tree";
import { WorkflowsButton } from "./workflows";
import { Warnings, type Warning } from "./warnings";

/** `query`: what the list is searched for. `health`: the overall score, once known. */
export function Header({ query, health, warnings = [] }: { query?: string; health?: number; warnings?: Warning[] }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-card px-3 lg:gap-3">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Queues and repos"
        title="Queues and repos"
        onClick={toggleRail}
        data-tour="rail-button"
      >
        <PanelLeft />
      </Button>
      <div className="flex min-w-0 items-center gap-2.5">
        <HealthLogo value={health} />
        <div className="min-w-0 leading-tight">
          <AppLink href="/" className="block truncate text-[15px] font-semibold hover:underline max-sm:hidden">
            GitHub Triage
          </AppLink>
          <LiveStatus />
        </div>
      </div>
      <button
        type="button"
        onClick={openCommandBar}
        data-tour="search"
        aria-label="Search, filter, or run a triage command"
        className="flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted max-lg:ml-auto lg:bg-muted/60 lg:px-3 lg:mx-auto lg:max-w-md lg:flex-1"
      >
        <Search aria-hidden className="size-4 shrink-0" />
        <span className={cn("hidden truncate lg:inline", query && "text-foreground")}>{query ?? "Search, filter, or triage command…"}</span>
        <Kbd className="ml-auto hidden shrink-0 border-0 bg-transparent px-0 lg:inline-flex">{isMac ? "⌘K" : "Ctrl K"}</Kbd>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        <Warnings warnings={warnings} />
        <NewVersion />
        <SyncButton />
        <WorkflowsButton />
        <ThemeToggle />
        <Account />
      </div>
    </header>
  );
}

/** The logo is the health tree, and all the header says of it: the score is in its title and on Health, which it opens. */
function HealthLogo({ value }: { value?: number }) {
  useTabIcon(value);
  useMood(value);
  const label = value === undefined ? "Health: checking" : `Health: ${rating(value).word}, ${value} out of 100`;
  return (
    <AppLink href={HEALTH} aria-label={label} title={label} data-tour="health" className="shrink-0 rounded-[25%]">
      <Logo value={value} className="size-8.5" />
    </AppLink>
  );
}

export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);

/**
 * Who's signed in, as their picture: a login can be 39 characters. The menu has it in full, the API quotas
 * (nobody needs those until they run low, and then the header warns) and,
 * deployed, Sign out; local mode has no session to end. Shares the inbox query, so it costs nothing extra.
 */
function Account() {
  const { data: result } = useInbox();
  const { data: session } = useSession();
  if (!result?.ok) return null;
  const { login, avatarUrl } = result.data.viewer;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={`Account @${login}`} title={`Signed in as @${login}`}>
          <img src={avatarUrl} alt="" width={24} height={24} className="size-6 rounded-full bg-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3">
        <div className="min-w-0 text-sm">
          <div className="text-xs text-muted-foreground">Signed in as</div>
          <div className="font-medium break-words">@{login}</div>
        </div>
        <div className="space-y-2">
          <Button variant="outline" size="sm" className="w-full max-sm:hidden" onClick={openShortcuts}>
            <Keyboard data-icon="inline-start" /> Keyboard shortcuts
          </Button>
          <PopoverClose asChild>
            <Button variant="outline" size="sm" className="w-full" onClick={startTour}>
              <Compass data-icon="inline-start" /> Take the tour
            </Button>
          </PopoverClose>
        </div>
        <div className="border-t pt-3">
          <p className="mb-1.5 text-xs text-muted-foreground">GitHub requests left this hour</p>
          <ApiBudgets />
        </div>
        {/* A plain form post to the Worker: POST so a prefetch can't sign you out. */}
        {session?.oauth && (
          <form action="/auth/logout" method="post">
            <Button type="submit" variant="outline" size="sm" className="w-full">
              <LogOut data-icon="inline-start" /> Sign out
            </Button>
          </form>
        )}
        <p className="text-xs text-muted-foreground">
          <a href={SOURCE_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
            Source code
          </a>{" "}
          under the AGPL license
        </p>
      </PopoverContent>
    </Popover>
  );
}

type Budget = RateLimits["rest"];
const isLow = (b: Budget) => b.remaining < b.limit * 0.1;

function ApiBudgets() {
  const { data: result } = useRateLimits();
  if (!result?.ok) return null;
  return (
    <dl className="grid grid-cols-[auto_1fr_3rem] items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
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

/** Which budgets are nearly gone, for the warning in the header. */
export function useLowBudgets(): { name: string; budget: Budget }[] {
  const { data } = useRateLimits();
  if (!data?.ok) return [];
  return [
    { name: "GraphQL", budget: data.data.graphql },
    { name: "REST", budget: data.data.rest },
  ].filter(({ budget }) => isLow(budget));
}
