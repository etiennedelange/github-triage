import { ExternalLink } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { startRecap, useRecap } from "@/client/api";
import { toast } from "@/client/toasts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Failure } from "@/lib/github/result";
import {
  PERIODS,
  sortFlags,
  type AlertChange,
  type Change,
  type CiFailure,
  type Flag,
  type Period,
  type Recap,
  type RepoRecap,
} from "@/lib/recap";
import { ago } from "@/lib/triage";

import { Age, Chip, RepoName, severityWords } from "./chips";
import { ErrorCard } from "./states";

const NAMES: Record<Period, string> = { 1: "Last 24 hours", 7: "Last 7 days", 30: "Last 30 days" };
/** Of each list, before "Show all". */
const SHOWN = 5;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What went into your repos over a period, what in it could be unsafe, and what broke and was fixed. */
export function Changes({ oauth }: { oauth: boolean }) {
  const [days, setDays] = useState<Period>(7);
  const { data, isError, error, refetch } = useRecap(days);

  // What you clicked to get here may be gone.
  useEffect(() => {
    const stream = document.getElementById("stream");
    stream?.focus({ preventScroll: true });
    stream?.scrollTo({ top: 0 });
  }, []);

  const failure: Failure | undefined = isError ? { kind: "unexpected", message: error.message } : data && !data.ok ? data.error : undefined;
  const { recap, claude, busy } = data?.ok ? data.data : {};
  return (
    <div className="mx-auto max-w-4xl px-4 pt-5 pb-12 @3xl:px-6 @3xl:pt-9">
      <h1 className="text-3xl leading-9 font-semibold tracking-[-0.015em]">What changed</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Period" className="flex gap-1">
          {PERIODS.map((p) => (
            <Button key={p} variant={p === days ? "secondary" : "ghost"} size="sm" aria-pressed={p === days} onClick={() => setDays(p)}>
              {NAMES[p]}
            </Button>
          ))}
        </div>
        {data?.ok && <Start days={days} again={!!recap} busy={busy ?? null} />}
      </div>
      {failure ? (
        <div className="mt-8">
          <ErrorCard error={failure} compact oauth={oauth} onRetry={() => void refetch()} />
        </div>
      ) : !data ? (
        <Skeleton className="mt-8 h-40 w-full" />
      ) : recap ? (
        <Report key={recap.until} recap={recap} />
      ) : (
        <p className="mt-6 max-w-[70ch] text-[15px] text-muted-foreground">
          Reads what was merged or pushed to each repo's default branch, failed CI and what got it passing again, and Dependabot alerts.
          Fixed rules flag what could be unsafe{claude ? ", and Claude reviews each diff" : ""}.
        </p>
      )}
      {data?.ok && !claude && (
        <p className="mt-9 text-xs text-muted-foreground">
          Claude's review isn't set up, so nobody has read the diffs: only fixed rules checked them. The README says how to turn it on.
        </p>
      )}
    </div>
  );
}

function Start({ days, again, busy }: { days: Period; again: boolean; busy: Period | null }) {
  const [asked, setAsked] = useState(false);
  const start = async () => {
    setAsked(true);
    try {
      const started = await startRecap(days);
      if (!started.ok) toast({ tone: "error", text: `Couldn't start: ${started.error.message}` });
    } catch (err) {
      toast({ tone: "error", text: `Couldn't start: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setAsked(false);
    }
  };
  const elsewhere = busy !== null && busy !== days;
  return (
    <>
      <Button size="sm" variant={again ? "outline" : "default"} disabled={asked || busy !== null} onClick={() => void start()}>
        {busy === days || asked ? "Summarizing…" : again ? "Summarize again" : "Summarize"}
      </Button>
      {elsewhere && <span className="text-[13px] text-muted-foreground">{NAMES[busy]} is being summarized first.</span>}
    </>
  );
}

function Report({ recap }: { recap: Recap }) {
  const { repos, state } = recap;
  const flags = sortFlags(repos.flatMap((r) => r.flags.map((flag) => ({ ...flag, repo: r.repo }))));
  const changes = repos.reduce((n, r) => n + r.changesInAll, 0);
  const active = repos.filter((r) => r.changesInAll).length;
  const unfixed = repos.flatMap((r) => r.failures).filter((f) => !f.fix).length;
  const reviewing = repos.filter((r) => r.review?.state === "running").length;
  const unreviewed = repos.filter((r) => r.review?.state === "none").length;
  const unread = repos.some((r) => r.unread.length);
  const quiet = recap.read - repos.length;
  return (
    <>
      <p role="status" className="mt-5 max-w-[70ch] text-[15px] text-muted-foreground">
        {state === "collecting"
          ? `Reading GitHub: ${recap.read} of ${plural(recap.total, "repo")}.`
          : `${plural(changes, "change")} in ${plural(active, "repo")}${unfixed ? `, and ${plural(unfixed, "CI failure")} not fixed yet` : ""}. Made ${ago(recap.until)}.`}
        {reviewing > 0 && ` Claude is reviewing ${plural(reviewing, "repo")}.`}
      </p>
      {recap.stopped && (
        <p className="mt-2 text-[15px] text-amber">
          Stopped after {recap.read} of {plural(recap.total, "repo")}, so this isn't everything: {recap.stopped}
        </p>
      )}
      <Section title="Could be unsafe" count={flags.length}>
        {flags.length ? (
          <Fold items={flags} shown={8} render={(f, i) => <FlagRow key={i} flag={f} repo={f.repo} />} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {state !== "done"
              ? "Nothing so far."
              : unread || unreviewed || recap.stopped
                ? "Nothing found, but not everything could be checked. See below."
                : "Nothing found."}
          </p>
        )}
      </Section>
      {repos.map((r) => (
        <Repo key={r.repo} recap={r} />
      ))}
      {quiet > 0 && <p className="mt-9 text-xs text-muted-foreground">Nothing happened in {plural(quiet, "other repo")}.</p>}
    </>
  );
}

function Repo({ recap: r }: { recap: RepoRecap }) {
  const fixed = r.changes.filter((c) => c.security);
  return (
    <section aria-label={r.repo} className="mt-10 border-t pt-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="min-w-0 text-xl font-semibold tracking-[-0.01em]">
          <RepoName repo={r.repo} />
        </h2>
        {r.commits > 0 && (
          <span className="text-[13px] text-muted-foreground">
            {plural(r.commits, "commit")}{" "}
            <span className="font-mono">
              +{r.additions} -{r.deletions}
            </span>
          </span>
        )}
        {r.url && r.commits > 0 && <Out href={r.url}>Full diff</Out>}
      </div>
      {r.review?.state === "done" && <p className="mt-2 max-w-[70ch] text-[15px] leading-relaxed text-fg-body">{r.review.summary}</p>}
      {r.review?.state === "running" && <p className="mt-2 text-sm text-muted-foreground">Claude is reviewing the diff.</p>}
      {r.review?.state === "none" && <p className="mt-2 text-sm text-amber">Not reviewed by Claude. {r.review.reason}</p>}
      <List
        title="Changes"
        items={r.changes}
        more={r.changesInAll - r.changes.length}
        render={(c) => <ChangeRow key={c.url} change={c} />}
      />
      <List title="Security fixes" items={fixed} render={(c) => <ChangeRow key={c.url} change={c} />} />
      <List title="Failed CI" items={r.failures} render={(f) => <FailureRow key={f.url} failure={f} />} />
      <List title="Dependabot alerts" items={r.alerts} render={(a) => <AlertRow key={a.url} alert={a} />} />
      {r.unread.length > 0 && <p className="mt-4 text-[13px] text-muted-foreground">Not checked: {r.unread.join("; ")}.</p>}
    </section>
  );
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <section aria-label={title} className="mt-8">
      <h2 className="mb-2 text-[15px] font-semibold">
        {title} {count > 0 && <span className="font-normal text-muted-foreground tabular-nums">{count}</span>}
      </h2>
      {children}
    </section>
  );
}

function List<T>({ title, items, more = 0, render }: { title: string; items: T[]; more?: number; render: (item: T) => ReactNode }) {
  if (!items.length) return null;
  return (
    <div className="mt-5">
      <h3 className="mb-1.5 text-[13px] font-medium text-muted-foreground">
        {title} <span className="tabular-nums">{items.length + more}</span>
      </h3>
      <Fold items={items} shown={SHOWN} render={render} />
      {more > 0 && <p className="mt-1 text-[13px] text-muted-foreground">{more} older ones are in the full diff.</p>}
    </div>
  );
}

function Fold<T>({ items, shown, render }: { items: T[]; shown: number; render: (item: T, i: number) => ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="space-y-2.5">{(all ? items : items.slice(0, shown)).map(render)}</ul>
      {items.length > shown && (
        <Button variant="ghost" size="xs" className="mt-1.5 -ml-2.5 text-muted-foreground" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </Button>
      )}
    </>
  );
}

function FlagRow({ flag, repo }: { flag: Flag; repo: string }) {
  const danger = flag.level === "danger";
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 text-[15px]">
      <Chip tone={danger ? "crimson" : "slate"}>{danger ? "Risky" : "Check"}</Chip>
      <div className="min-w-0">
        <Linked href={flag.url}>{flag.title}</Linked>
        <div className="flex min-w-0 flex-wrap gap-x-3 text-[13px] text-muted-foreground">
          <RepoName repo={repo} />
          {flag.path && <span className="min-w-0 font-mono break-all">{flag.path}</span>}
          {flag.by === "claude" && <span>Claude's judgement</span>}
        </div>
        {flag.why && <p className="max-w-[70ch] text-[13px] text-muted-foreground">{flag.why}</p>}
      </div>
    </li>
  );
}

function ChangeRow({ change: c }: { change: Change }) {
  return (
    <Row
      detail={
        <>
          {c.number ? <span className="font-mono">#{c.number}</span> : <span>No pull request</span>}
          <span>{c.author}</span>
          <Age iso={c.at} verb="Merged" />
        </>
      }
    >
      <Linked href={c.url}>{c.title}</Linked>
    </Row>
  );
}

function FailureRow({ failure: f }: { failure: CiFailure }) {
  return (
    <Row
      detail={
        <>
          {f.failed.length > 0 && <span className="min-w-0 break-words">{f.failed.join("; ")}</span>}
          <Age iso={f.at} verb="Failed" />
          {f.fix ? (
            <span className="min-w-0">
              {f.fix.how === "rerun" ? (
                "Passed when run again, with no change"
              ) : (
                <>
                  Passed again with <Linked href={f.fix.url}>{f.fix.title}</Linked>
                </>
              )}
            </span>
          ) : (
            <span className="font-medium text-crimson">Hasn't passed since</span>
          )}
        </>
      }
    >
      <Linked href={f.url}>{f.workflow}</Linked> <span className="text-muted-foreground">on</span>{" "}
      <span className="font-mono text-[0.93em] break-all">{f.branch}</span>
      {f.times > 1 && <span className="text-muted-foreground">, {f.times} times</span>}
    </Row>
  );
}

const WHAT: Record<AlertChange["what"], string> = { opened: "New", fixed: "Fixed", dismissed: "Dismissed" };

function AlertRow({ alert: a }: { alert: AlertChange }) {
  return (
    <Row
      detail={
        <>
          <span className="font-mono">{a.package}</span>
          <span>{severityWords(a.severity)}</span>
          <Age iso={a.at} verb={WHAT[a.what]} />
        </>
      }
    >
      <span className="text-muted-foreground">{WHAT[a.what]}:</span> <Linked href={a.url}>{a.title}</Linked>
    </Row>
  );
}

const Row = ({ children, detail }: { children: ReactNode; detail: ReactNode }) => (
  <li className="min-w-0 text-[15px]">
    <div className="break-words">{children}</div>
    <div className="flex min-w-0 flex-wrap gap-x-3 text-[13px] text-muted-foreground">{detail}</div>
  </li>
);

const Linked = ({ href, children }: { href?: string; children: ReactNode }) =>
  href ? (
    <a href={href} target="_blank" rel="noreferrer" className="hover:underline">
      {children}
    </a>
  ) : (
    <span>{children}</span>
  );

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a
    href={href}
    target="_blank"
    rel="noreferrer"
    className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:underline"
  >
    {children} <ExternalLink aria-hidden className="size-3" />
  </a>
);
