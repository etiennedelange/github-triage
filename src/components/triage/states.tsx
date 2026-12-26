import { CircleHelp, RotateCw, TriangleAlert } from "lucide-react";

import { useInbox } from "@/client/api";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Failure } from "@/lib/github/result";
import { ago } from "@/lib/triage";

/**
 * Inside a list (`compact`) it's plain content, not a card within the card. It says what went
 * wrong in words, keeps GitHub's raw message behind Details, and offers a retry.
 */
export function ErrorCard({ error, compact, oauth, onRetry }: { error: Failure; compact?: boolean; oauth: boolean; onRetry?: () => void }) {
  const noToken = error.kind === "no-token";
  const box = compact ? "text-sm" : "mx-auto max-w-xl rounded-xl border bg-card p-6";
  if (noToken && oauth) {
    return (
      <div role="alert" className={box}>
        <div className="flex items-center gap-2 font-semibold">
          <CircleHelp aria-hidden className="size-4 text-muted-foreground" />
          Sign in again
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Your GitHub session ended (tokens expire after six months unused, or were revoked).
        </p>
        {/* A plain link: /auth/* is handled by the Worker. */}
        <a
          href="/auth/login"
          className="mt-3 inline-flex h-8 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background hover:bg-foreground/90"
        >
          Sign in with GitHub
        </a>
      </div>
    );
  }
  if (noToken) {
    return (
      <div role="alert" className={box}>
        <div className="flex items-center gap-2 font-semibold">
          <CircleHelp aria-hidden className="size-4 text-muted-foreground" />
          Connect GitHub
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Local development reads GitHub with your own token, server-side only. Put it in{" "}
          <code className="font-mono text-foreground">.dev.vars</code> as <code className="font-mono text-foreground">GITHUB_TOKEN=…</code>{" "}
          (for example <code className="font-mono text-foreground">gh auth token</code>, with{" "}
          <code className="font-mono text-foreground">security_events</code> for security alerts) and restart{" "}
          <code className="font-mono text-foreground">pnpm dev</code>.
        </p>
      </div>
    );
  }
  const rejected = error.status === 401;
  const explain = rejected
    ? "The token was revoked or has expired. Sign in again, or replace GITHUB_TOKEN in local mode."
    : error.kind === "github"
      ? `GitHub returned an error${error.status ? ` (${error.status})` : ""}. It's often temporary.`
      : error.message.startsWith("Unexpected GitHub response")
        ? "GitHub answered in a shape this dashboard doesn't expect."
        : "The request didn't complete. Check your connection, then try again.";
  return (
    <div role="alert" className={box}>
      <div className="flex items-center gap-2 font-semibold">
        <TriangleAlert aria-hidden className="size-4 text-destructive" />
        {rejected ? "GitHub rejected the token" : "Couldn't load from GitHub"}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{explain}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {onRetry && (
          <Button variant="outline" size="xs" onClick={onRetry}>
            <RotateCw data-icon="inline-start" />
            Try again
          </Button>
        )}
        <details className="min-w-0 text-xs text-muted-foreground">
          <summary className="cursor-pointer hover:text-foreground">Details</summary>
          <p className="mt-1 font-mono break-words">{error.message}</p>
        </details>
      </div>
    </div>
  );
}

/** Above a board GitHub couldn't refresh: how old it is. It retries by itself (see useInbox). */
export function StaleNotice({ error, fetchedAt }: { error: Failure; fetchedAt: string }) {
  const { refetch, isFetching } = useInbox();
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <TriangleAlert aria-hidden className="size-4 text-orange-text" />
      <p title={error.message}>
        {error.kind === "github" ? "GitHub" : "The server"} didn't answer{error.status && error.status >= 500 ? ` (${error.status})` : ""}.
        This list loaded {ago(fetchedAt)}.
      </p>
      <Button variant="outline" size="xs" disabled={isFetching} onClick={() => void refetch()}>
        <RotateCw data-icon="inline-start" />
        {isFetching ? "Trying" : "Try again"}
      </Button>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-x-14 gap-y-10 lg:flex-row" aria-busy aria-label="Loading">
      <div className="min-w-0 flex-1 space-y-7">
        <div className="space-y-3">
          <Skeleton className="h-10 w-80 max-w-full" />
          <Skeleton className="h-5 w-96 max-w-full" />
        </div>
        {[4, 3, 2].map((rows, i) => (
          <div key={i} className="flex flex-col gap-x-6 gap-y-3 border-t pt-4 sm:flex-row">
            <Skeleton className="h-7 w-24 shrink-0 sm:mr-10" />
            <div className="flex-1 space-y-4">
              {Array.from({ length: rows }, (_, j) => (
                <div key={j} className="space-y-2">
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="space-y-4 lg:w-80">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-8" />
        ))}
      </div>
    </div>
  );
}
