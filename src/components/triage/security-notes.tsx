import { TriangleAlert } from "lucide-react";

import type { SecurityReport } from "@/lib/github/security";
import { ago, type AlertSource } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { SOURCE, TONE } from "./rows";
import type { Loaded } from "./shared";
import { ErrorCard } from "./states";

const SOURCES = Object.keys(SOURCE) as AlertSource[];
const scanned = (report: SecurityReport, repo?: string) => report.repos.filter((r) => !repo || r.repo === repo);

/**
 * Why the alerts may not be the whole picture, or null when they are. It shows even with no
 * alerts, so an empty list is never a false all-clear.
 */
export function securityNotice(security: Loaded<SecurityReport>, repo: string | undefined, oauth: boolean) {
  if (security.state === "pending") return <p className="text-sm text-muted-foreground">Checking security alerts…</p>;
  if (security.state === "failed") {
    const { error, retry } = security;
    if (error.kind === "scanning") return <p className="text-sm text-muted-foreground">{error.message}</p>;
    return <ErrorCard error={error} compact oauth={oauth} onRetry={retry} />;
  }
  const report = security.data;
  const repos = scanned(report, repo);
  const forbidden = repos.some((r) => SOURCES.some((s) => r.scanners[s].status === "forbidden"));
  const errored = repos.flatMap((r) =>
    SOURCES.filter((s) => r.scanners[s].status === "error").map((s) => `${r.repo} (${SOURCE[s].label})`),
  );
  if (!forbidden && !errored.length) return null;
  return (
    <div className="space-y-2 text-xs">
      {forbidden && (
        <p role="status" className={cn("flex items-start gap-1.5 rounded-md px-2 py-1.5", TONE.warning)}>
          <TriangleAlert aria-hidden className="mt-px size-3 shrink-0" />
          <span className="min-w-0">
            Some scanners returned 403, so their results are missing from this list. If you use a gh CLI token locally, run{" "}
            <code className="font-mono">gh auth refresh -s security_events</code>. With a fine-grained token, grant read access to
            Dependabot alerts, code scanning alerts and secret scanning alerts.
          </span>
        </p>
      )}
      {errored.length > 0 && (
        <p role="alert" className="break-words text-destructive">
          Couldn't scan: {errored.join(", ")}
        </p>
      )}
    </div>
  );
}

/** What the last scan covered. */
export function SecurityCoverage({ report, repo }: { report: SecurityReport; repo?: string }) {
  const repos = scanned(report, repo);
  if (!repos.length) return <p>No repositories scanned.</p>;
  const on = (s: AlertSource) => repos.filter((r) => r.scanners[s].status === "ok").length;
  return (
    <>
      <p>
        {repos.length} {repos.length === 1 ? "repo" : "repos"} scanned {ago(report.scannedAt)}:{" "}
        {SOURCES.map((s) => `${SOURCE[s].label} on ${on(s)}`).join(", ")}.
      </p>
      {report.truncated.length > 0 && <p>Only the first 100 alerts are shown for {report.truncated.join(", ")}.</p>}
    </>
  );
}
