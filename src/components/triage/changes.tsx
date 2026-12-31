import { Circle, CircleCheck, ExternalLink, ScanSearch } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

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
  type ClaudeSetup,
  type CiFailure,
  type Flag,
  type Period,
  type Recap,
  type RepoRecap,
} from "@/lib/recap";
import { cardSpans } from "@/lib/recap-hub";
import { ago } from "@/lib/triage";
import { cn } from "@/lib/utils";

import { Age, RepoName, severityWords } from "./chips";
import { FoldButton } from "./fold";
import { RecapHub } from "./recap-hub";
import { ErrorCard } from "./states";

const NAMES: Record<Period, string> = { 1: "Last 24 hours", 7: "Last 7 days", 30: "Last 30 days" };
/** Of each list, before "Show all". */
const SHOWN = 5;
/** Of the risky finds, before "Show all": two rows. */
const CARDS = 6;
const SPAN: Record<number, string> = { 2: "@2xl:col-span-2", 3: "@2xl:col-span-3", 6: "@2xl:col-span-6" };

type Found = Flag & { repo: string };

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
  const { recap, setup, making } = data?.ok ? data.data : {};
  return (
    <div className="mx-auto max-w-4xl px-4 pt-5 pb-12 @3xl:px-6 @3xl:pt-9">
      <h1 className="text-3xl leading-9 font-semibold tracking-[-0.015em]">What changed</h1>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Period" className="flex flex-wrap gap-1">
          {PERIODS.map((p) => (
            <Button key={p} variant={p === days ? "secondary" : "ghost"} size="sm" aria-pressed={p === days} onClick={() => setDays(p)}>
              {NAMES[p]}
            </Button>
          ))}
        </div>
        {data?.ok && <Start days={days} again={!!recap} busy={making?.days ?? null} />}
      </div>
      {setup && <SetUpClaude setup={setup} />}
      {failure ? (
        <div className="mt-8">
          <ErrorCard error={failure} compact oauth={oauth} onRetry={() => void refetch()} />
        </div>
      ) : !data ? (
        <Skeleton className="mt-8 h-40 w-full" />
      ) : recap ? (
        <Report key={recap.until} recap={recap} queue={making?.days === days ? making.queue : undefined} />
      ) : (
        <p className="mt-6 max-w-[70ch] text-[15px] text-muted-foreground">
          Reads what was merged or pushed to each repo's default branch, failed CI and what got it passing again, and Dependabot alerts.
          Fixed rules flag what could be unsafe{setup === null ? ", and Claude reviews each diff" : ""}.
        </p>
      )}
    </div>
  );
}

const GUIDE = "https://github.com/etiennedelange/github-triage#claudes-review-optional";

/** Stays until it's done: without it nobody has read the diffs, and nothing else says this feature exists. */
function SetUpClaude({ setup }: { setup: ClaudeSetup }) {
  const steps = [
    {
      done: setup.agent && setup.environment,
      title: "Create the reviewer",
      detail: "One command makes the agent in your Anthropic account.",
    },
    { done: setup.signIn, title: "Let this app sign in", detail: "Without a stored key, or with an API key if you prefer." },
  ];
  const left = steps.filter((s) => !s.done).length;
  return (
    <section aria-labelledby="set-up-claude" className="mt-6 rounded-xl border bg-card p-5 @3xl:p-6">
      <div className="flex items-start gap-3">
        <ScanSearch aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0">
          <h2 id="set-up-claude" className="text-[15px] font-semibold">
            Set up Claude to review your changes
          </h2>
          <p className="mt-1 max-w-[70ch] text-sm text-fg-body">
            Claude reads the diffs, tells you in plain words what really changed, and points out what could be unsafe. Until it's set up,
            only fixed rules check your code, and they miss anything that takes understanding.
          </p>
          <ol className="mt-4 space-y-2.5">
            {steps.map((s) => (
              <li key={s.title} className="flex gap-2.5 text-sm">
                {s.done ? (
                  <CircleCheck aria-hidden data-tone="emerald" className="mt-0.5 size-4 shrink-0 text-tone" />
                ) : (
                  <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                )}
                <div className="min-w-0">
                  <span className="font-medium">{s.title}</span>
                  {s.done && <span className="text-muted-foreground"> (done)</span>}
                  <p className="text-[13px] text-muted-foreground">{s.detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <a
              href={GUIDE}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-sm font-medium hover:bg-muted"
            >
              {left < steps.length ? "Finish setting up" : "Show me how"} <ExternalLink aria-hidden className="size-3.5" />
            </a>
            <p className="text-[13px] text-muted-foreground">
              Up to about $0.50 per repo each time. Your diffs, private ones too, then go to Anthropic.
            </p>
          </div>
        </div>
      </div>
    </section>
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

/** `queue`: the repos in the order they are read, while it is being made. */
function Report({ recap, queue }: { recap: Recap; queue?: string[] }) {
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
      {queue && state !== "done" && <RecapHub recap={recap} queue={queue} />}
      <Section title="Could be unsafe" count={0}>
        {flags.length ? (
          <Flags flags={flags} />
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
  const [open, setOpen] = useState(true);
  const partsId = useId();
  const fixed = r.changes.filter((c) => c.security);
  const risky = r.flags.filter((f) => f.level === "danger").length;
  const unfixed = r.failures.filter((f) => !f.fix).length;
  return (
    <section aria-label={r.repo} className="mt-10 border-t pt-6">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="-ml-2 min-w-0 text-xl font-semibold tracking-[-0.01em]">
          <FoldButton open={open} controls={partsId} onClick={() => setOpen(!open)} className="px-2 py-0.5">
            <RepoName repo={r.repo} />
          </FoldButton>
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
        {/* Folded, it still says what's wrong. */}
        {!open && risky > 0 && <span className="text-[13px] text-crimson">{risky} risky</span>}
        {!open && unfixed > 0 && <span className="text-[13px] text-crimson">{unfixed} failing</span>}
      </div>
      {open && (
        <div id={partsId}>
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
        </div>
      )}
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

type FoldProps<T> = { items: T[]; shown: number; render: (item: T, i: number) => ReactNode; className?: string };

function Fold<T>({ items, shown, render, className = "space-y-2.5" }: FoldProps<T>) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className={className}>{(all ? items : items.slice(0, shown)).map(render)}</ul>
      {items.length > shown && <ShowAll all={all} count={items.length} onClick={() => setAll(!all)} />}
    </>
  );
}

const ShowAll = ({ all, count, onClick }: { all: boolean; count: number; onClick: () => void }) => (
  <Button variant="ghost" size="xs" className="mt-1.5 -ml-2.5 text-muted-foreground" aria-expanded={all} onClick={onClick}>
    {all ? "Show fewer" : `Show all ${count}`}
  </Button>
);

/** What could be unsafe: a card for each risky find, with why, and a line for each thing to check. */
function Flags({ flags }: { flags: Found[] }) {
  const risky = flags.filter((f) => f.level === "danger");
  const check = flags.filter((f) => f.level !== "danger");
  return (
    <>
      <p className="-mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
        {risky.length > 0 && (
          <span className="flex gap-1.5 text-crimson">
            <Mark risky />
            {risky.length} risky
          </span>
        )}
        {check.length > 0 && (
          <span className="flex gap-1.5">
            <Mark />
            {check.length} to check
          </span>
        )}
        <span>in {plural(new Set(flags.map((f) => f.repo)).size, "repo")}</span>
      </p>
      {risky.length > 0 && <RiskyCards flags={risky} />}
      {check.length > 0 && (
        <>
          <h3 className="mt-6 mb-1 text-[15px] font-semibold">To check</h3>
          <Fold
            items={check}
            shown={8}
            className="grid gap-x-10 @2xl:grid-cols-2"
            render={(f, i) => (
              <li key={i} className="flex min-w-0 gap-1.5 py-1.5 text-sm" title={[f.why, f.path].filter(Boolean).join("\n")}>
                <Mark />
                <span className="min-w-0">
                  <Linked href={f.url}>{f.title}</Linked>
                  <RepoName repo={f.repo} className="ml-2 inline-flex max-w-full align-bottom text-[13px] text-muted-foreground" />
                </span>
              </li>
            )}
          />
        </>
      )}
    </>
  );
}

function RiskyCards({ flags }: { flags: Found[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? flags : flags.slice(0, CARDS);
  const spans = cardSpans(shown.length);
  return (
    <>
      <ul className="mt-4 grid gap-3 @2xl:grid-cols-6">
        {shown.map((f, i) => (
          <li key={i} className={cn("grid min-w-0", SPAN[spans[i]])}>
            <RiskyCard flag={f} />
          </li>
        ))}
      </ul>
      {flags.length > CARDS && <ShowAll all={all} count={flags.length} onClick={() => setAll(!all)} />}
    </>
  );
}

function RiskyCard({ flag }: { flag: Found }) {
  const Card = flag.url ? "a" : "div";
  return (
    <Card
      {...(flag.url && { href: flag.url, target: "_blank", rel: "noreferrer" })}
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card px-4 py-3.5 text-[13px] text-fg-body",
        flag.url && "transition-colors hover:border-line-strong",
      )}
    >
      <RepoName repo={flag.repo} className="text-muted-foreground" />
      <span className="flex gap-1.5 text-[15px] leading-snug font-medium text-foreground">
        <Mark risky />
        <span className="min-w-0 break-words">
          <span className="sr-only">Risky: </span>
          {flag.title}
        </span>
      </span>
      {flag.why && <span>{flag.why}</span>}
      {(flag.path || flag.by === "claude") && (
        <span className="mt-auto flex flex-wrap gap-x-3 pt-1 text-xs text-muted-foreground">
          {flag.path && <span className="min-w-0 font-mono break-all">{flag.path}</span>}
          {flag.by === "claude" && <span>Claude's judgement</span>}
        </span>
      )}
    </Card>
  );
}

/** A triangle for risky, a ring for what to check, so it isn't told by colour alone. */
const Mark = ({ risky }: { risky?: boolean }) => (
  <svg aria-hidden viewBox="0 0 12 12" fill="none" className="mt-1 size-3 shrink-0">
    {risky ? (
      <path d="M6 1.2 11.3 10.6H.7Z" className="fill-crimson" />
    ) : (
      <circle cx={6} cy={6} r={3.6} strokeWidth={1.6} className="stroke-muted-foreground" />
    )}
  </svg>
);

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
