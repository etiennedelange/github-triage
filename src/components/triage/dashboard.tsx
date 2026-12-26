import { ChevronDown, LogOut, X } from "lucide-react";

import { useInbox, useRateLimits, useSession } from "@/client/api";
import { AppLink, boardHref, useRepoFilter, useView, type View } from "@/client/url";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { RateLimits } from "@/lib/github/inbox";
import { cn } from "@/lib/utils";

import { LiveBoard } from "./live-board";
import { DashboardSkeleton, ErrorCard } from "./states";

/** The inbox comes first; alerts, branches and stars are queries of their own that fill in on the board. */
export function Dashboard() {
  const repo = useRepoFilter();
  const view = useView();
  const inbox = useInbox();
  const session = useSession();
  const oauth = session.data?.oauth ?? false;

  if (inbox.isPending) return <DashboardSkeleton />;
  const retry = () => void inbox.refetch();
  if (inbox.isError) return <ErrorCard error={{ kind: "unexpected", message: inbox.error.message }} oauth={oauth} onRetry={retry} />;
  if (!inbox.data.ok) return <ErrorCard error={inbox.data.error} oauth={oauth} onRetry={retry} />;

  return <LiveBoard inbox={inbox.data.data} repo={repo} view={view} oauth={oauth} contextLine={<ContextLine repo={repo} view={view} />} />;
}

const VIEWS: [view: View, label: string][] = [
  ["todo", "To do"],
  ["repos", "By repo"],
];

export function ViewTabs({ className }: { className?: string }) {
  const active = useView();
  const repo = useRepoFilter();
  return (
    <nav aria-label="View" className={cn("flex gap-1", className)}>
      {VIEWS.map(([view, label]) => (
        <AppLink
          key={view}
          href={boardHref({ view, repo })}
          aria-current={active === view ? "page" : undefined}
          className={cn(
            "inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium transition-colors",
            active === view ? "bg-muted" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {label}
        </AppLink>
      ))}
    </nav>
  );
}

/** Only there when it has something to say: an active repo filter, or an API budget running low. */
function ContextLine({ repo, view }: { repo?: string; view: View }) {
  const { data: limits } = useRateLimits();
  const low = limits?.ok && (isLow(limits.data.graphql) || isLow(limits.data.rest));
  if (!repo && !low) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      {repo && (
        <AppLink
          href={boardHref({ view })}
          className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-foreground hover:bg-muted/70"
        >
          {repo} <X aria-label="Clear filter" className="size-3" />
        </AppLink>
      )}
      <ApiBudgets onlyLow />
    </div>
  );
}

/**
 * Who's signed in, at the right end of the header where accounts usually live. Deployed, it
 * opens a menu with Sign out; local mode has no session to end, so there it's just the avatar.
 * Shares the inbox query, so it costs nothing extra.
 */
export function Account() {
  const { data: result } = useInbox();
  const { data: session } = useSession();
  if (!result?.ok) return null;
  const { viewer } = result.data;
  const avatar = <img src={viewer.avatarUrl} alt="" width={20} height={20} className="size-5 rounded-full" />;
  // Phones need the header room for Live and Refresh, so the login shows from sm up.
  const login = <span className="hidden max-w-40 truncate sm:inline">@{viewer.login}</span>;
  if (!session?.oauth) {
    return (
      <span title={`Signed in as @${viewer.login}`} className="inline-flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        {avatar}
        {login}
      </span>
    );
  }
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={`Account @${viewer.login}`} className="text-muted-foreground">
          {avatar}
          {login}
          <ChevronDown aria-hidden data-icon="inline-end" className="size-3.5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-56 space-y-3">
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

export function ApiBudgets({ onlyLow }: { onlyLow?: boolean }) {
  const { data: result } = useRateLimits();
  if (!result?.ok) return null;
  const { graphql, rest } = result.data;
  if (onlyLow && !isLow(graphql) && !isLow(rest)) return null;
  return (
    <span className="inline-flex items-center gap-x-2">
      <Budget name="GraphQL" hint="PR & issue panels" {...graphql} />
      <span aria-hidden>·</span>
      <Budget name="REST" hint="security scans, 3 per repo" {...rest} />
    </span>
  );
}

const isLow = (b: RateLimits["rest"]) => b.remaining < b.limit * 0.1;

function Budget({ name, hint, remaining, limit, resetAt }: { name: string; hint: string } & RateLimits["rest"]) {
  return (
    <span
      title={`${name} API (${hint}): ${remaining.toLocaleString()} of ${limit.toLocaleString()} left this hour. Resets ${new Date(resetAt).toLocaleTimeString()}.`}
      className={cn("tabular-nums", isLow({ remaining, limit, resetAt }) && "text-destructive")}
    >
      {name} {remaining.toLocaleString()}/{limit.toLocaleString()}
    </span>
  );
}
