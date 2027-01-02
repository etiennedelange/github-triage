import { ChevronDown, CircleCheck, CircleDashed, CircleX, ExternalLink, Maximize2, Minimize2, X, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { lazy, Suspense, useId, useState, type ReactNode } from "react";

import { useBusy } from "@/client/act";
import { useAlertDetail, useIssueDetail, usePrDetail } from "@/client/api";
import { mark, SNOOZES, unmark } from "@/client/marks";
import { toast } from "@/client/toasts";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { CheckOutcome, CheckSummary, DiffFile, PrDetail } from "@/lib/github/detail";
import type { Failure, Result } from "@/lib/github/result";
import type { Issue, SecurityAlert } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { ItemOf, WorkItem } from "@/lib/workbench";

import { Age, BRANCH_STATE, Chip, CiChip, DiffStat, PrStateChip, SeverityChip, SOURCE, RepoName } from "./chips";
import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { useWorkbench } from "./context";
import { FoldButton, Unfold } from "./fold";
import { menuContent, menuItem } from "./filter-menus";
import { ActionButton, itemActions, revokeUrl, type ItemAction } from "./item-actions";
import { checksWere, Edit, stateWas, useEdits } from "./redline";
import { Comments } from "./row";

/** `settled`: you've stopped on this item, so it's worth asking GitHub about. */
export function Inspector({ settled }: { settled: boolean }) {
  const { active } = useWorkbench();
  return (
    <div className="@container relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {active ? (
        <article
          key={active.id}
          aria-label="Selected item"
          className="mx-auto grid max-w-184 grid-cols-1 gap-x-14 gap-y-7 px-4 pt-4 pb-16 @2xl:px-10 @2xl:pt-9 @4xl:max-w-272 @4xl:grid-cols-[minmax(0,1fr)_13rem] @4xl:grid-rows-[auto_1fr]"
        >
          <Detail item={active} settled={settled} />
        </article>
      ) : (
        <p className="py-24 text-center text-muted-foreground">Pick an item to read it here.</p>
      )}
    </div>
  );
}

const TYPE: Record<WorkItem["kind"], string> = { pr: "PR", issue: "Issue", alert: "Alert", branch: "Branch", event: "Activity" };

/**
 * One item as a page: what it is and what you can do about it, then its text. The facts sit beside the
 * text where there's room, as an index does in a book, and in a line above it where there isn't.
 */
function Page({
  item,
  detail,
  facts,
  labelled,
  children,
}: {
  item: WorkItem;
  detail?: PrDetail;
  facts: Record<string, ReactNode>;
  /** The facts mean nothing without their names, so those stay in a narrow pane too. */
  labelled?: boolean;
  children?: ReactNode;
}) {
  const { close, wide, widen } = useWorkbench();
  const Widen = wide ? Minimize2 : Maximize2;
  const number =
    item.kind === "pr" ? item.pr.number : item.kind === "issue" ? item.issue.number : item.kind === "alert" ? item.alert.number : undefined;
  const icon =
    "-my-1 grid size-7 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <>
      <header className="space-y-3 border-b pb-6">
        <div className="flex min-w-0 items-center gap-1 text-sm">
          <p className="mr-auto flex min-w-0 gap-2 whitespace-nowrap text-muted-foreground">
            {item.repo && (
              <>
                <RepoName repo={item.repo} />
                <span aria-hidden>/</span>
              </>
            )}
            <span className="shrink-0">
              {TYPE[item.kind]}
              {number !== undefined && ` #${number}`}
            </span>
          </p>
          <a href={item.url} target="_blank" rel="noreferrer" aria-label="Open on GitHub" title="Open on GitHub (o)" className={icon}>
            <ExternalLink aria-hidden className="size-4" />
          </a>
          {/* On small screens the panel has its own, and no list beside it. */}
          <button
            type="button"
            onClick={() => widen(!wide)}
            aria-label="Full width"
            aria-pressed={wide}
            title={wide ? "Show the list again (f)" : "Full width (f)"}
            className={cn(icon, "max-lg:hidden")}
          >
            <Widen aria-hidden className="size-4" />
          </button>
          <button type="button" onClick={close} aria-label="Close" title="Close (Esc)" className={cn(icon, "max-lg:hidden")}>
            <X aria-hidden className="size-4" />
          </button>
        </div>
        <h2
          className={cn(
            "leading-[1.25] font-semibold break-words",
            item.kind === "branch" ? "font-mono text-lg" : "text-2xl tracking-[-0.015em] @2xl:text-[1.75rem]",
          )}
        >
          {item.title}
        </h2>
        <Controls item={item} detail={detail} />
      </header>
      <Facts facts={facts} labelled={labelled} />
      <div className="min-w-0 space-y-7 empty:hidden @4xl:col-start-1">{children}</div>
    </>
  );
}

function Detail({ item, settled }: { item: WorkItem; settled: boolean }) {
  switch (item.kind) {
    case "pr":
      return <PrBody item={item} settled={settled} />;
    case "issue":
      return <IssueBody item={item} settled={settled} />;
    case "alert":
      return <AlertBody item={item} settled={settled} />;
    case "branch":
      return <BranchBody item={item} />;
    case "event":
      return <EventBody item={item} />;
  }
}

/** What a request for more about an item came to. */
function detailOf<T>(q: { data?: Result<T>; error: Error | null }): { data?: T; failure?: Failure } {
  if (q.data?.ok) return { data: q.data.data };
  if (q.data) return { failure: q.data.error };
  return { failure: q.error ? { kind: "unexpected", message: q.error.message } : undefined };
}

function Missing({ failure, what }: { failure: Failure; what: string }) {
  return (
    <p role="status" title={failure.message} className="text-xs text-muted-foreground">
      GitHub didn't send {what}
      {failure.status ? ` (${failure.status})` : ""}. Everything else here is current.
    </p>
  );
}

// ---------- Pull request ----------

function PrBody({ item, settled }: { item: ItemOf<"pr">; settled: boolean }) {
  const { pr, mine } = item;
  const { news, was, ...edited } = useEdits(item);
  const { data, failure } = detailOf(usePrDetail(pr, settled));
  const checks = data?.checks;
  return (
    <Page
      item={item}
      detail={data}
      facts={{
        State: (
          <Edit news={edited.state ? news : undefined} was={edited.state ? stateWas(was) : undefined}>
            <PrStateChip pr={pr} mine={mine} asked={item.home === "review"} />
          </Edit>
        ),
        Checks: pr.checks !== "none" && (
          <a href={`${pr.url}/checks`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 hover:underline">
            <Edit news={edited.checks ? news : undefined} was={edited.checks ? checksWere(was) : undefined}>
              <CiChip state={pr.checks} />
            </Edit>
            {pr.checks === "unknown" && <span className="text-muted-foreground">See them on GitHub</span>}
            {/* A ratio only when every check was counted. */}
            {checks && <span className="text-muted-foreground">{checks.partial ? checks.total : `${checks.passed}/${checks.total}`}</span>}
          </a>
        ),
        Author: pr.author,
        Updated: <Age iso={pr.updatedAt} stale />,
        Size: (
          <>
            <DiffStat pr={pr} />
            {data && ` in ${data.files} ${data.files === 1 ? "file" : "files"}`}
          </>
        ),
        Branch: data && (
          <span className="font-mono text-[13px] break-all">
            {data.head} into {data.base}
          </span>
        ),
        Comments: pr.comments > 0 && <Comments item={pr} />,
        Claude: pr.claude && <ClaudeStatusPill status={pr.claude} />,
        Labels: pr.labels.length > 0 && <Labels labels={pr.labels} />,
      }}
    >
      {failure ? (
        <Missing failure={failure} what="the diff and checks" />
      ) : data ? (
        <>
          {/* What it's for, then what it does. */}
          {checks && checks.notable.length > 0 && <Checks checks={checks} />}
          {data.body && <Body text={data.body} />}
          <Diff files={data.diff} total={data.files} url={`${pr.url}/files`} />
        </>
      ) : (
        <Lines label="Loading the description" />
      )}
    </Page>
  );
}

const OUTCOME: Record<CheckOutcome, { icon: LucideIcon; className: string; words: string }> = {
  passed: { icon: CircleCheck, className: "text-emerald", words: "passed" },
  failed: { icon: CircleX, className: "text-crimson", words: "failed" },
  pending: { icon: CircleDashed, className: "text-muted-foreground", words: "running" },
};

/** The ones to know about, by name. */
function Checks({ checks: { notable } }: { checks: CheckSummary }) {
  return (
    <section aria-label="Checks" className="text-sm">
      <ul className="space-y-1.5">
        {notable.map((c) => {
          const { icon: Icon, className, words } = OUTCOME[c.outcome];
          const name = <span className="truncate">{c.name}</span>;
          return (
            <li key={`${c.name} ${c.url}`} className="flex min-w-0 items-center gap-1.5">
              <Icon aria-hidden className={cn("size-3.5 shrink-0", className)} />
              {c.url && /^https?:/.test(c.url) ? (
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="-my-1 min-w-0 truncate rounded-sm py-1 hover:underline focus-visible:-outline-offset-2"
                >
                  {name}
                </a>
              ) : (
                name
              )}
              <span className="shrink-0 text-muted-foreground">{words}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Diff({ files, total, url }: { files: DiffFile[]; total: number; url: string }) {
  if (!files.length)
    return total > 0 ? (
      <p className="text-xs text-muted-foreground">
        No text preview for these files.{" "}
        <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
          Open the diff
        </a>
      </p>
    ) : null;
  return (
    <section aria-label="Diff preview" className="space-y-2">
      {files.map((f) => (
        <FileDiff key={f.path} file={f} />
      ))}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="-my-1 inline-block py-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
      >
        {total > files.length ? `See all ${total} files` : files.some((f) => f.cut) ? "See the full diff" : "Open the diff"}
      </a>
    </section>
  );
}

function FileDiff({ file: f }: { file: DiffFile }) {
  const [open, setOpen] = useState(true);
  const linesId = useId();
  return (
    <figure className="overflow-hidden rounded-md border bg-background">
      <figcaption className={cn("font-mono text-xs", open && "border-b")}>
        <FoldButton
          open={open}
          controls={linesId}
          onClick={() => setOpen(!open)}
          className="gap-2 rounded-none px-2.5 py-1.5 focus-visible:-outline-offset-2"
        >
          {/* The end of a path says the most, so that's what stays when it's cut. */}
          <span className="min-w-0 truncate text-muted-foreground [direction:rtl]" title={f.path}>
            <bdi>{f.path}</bdi>
          </span>
          <span className="order-1 ml-auto shrink-0">
            <span className="text-emerald">+{f.additions}</span> <span className="text-crimson">-{f.deletions}</span>
          </span>
        </FoldButton>
      </figcaption>
      <Unfold open={open} id={linesId}>
        {/* Focusable, so a keyboard can scroll it sideways. */}
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
        <pre tabIndex={0} className="overflow-x-auto py-1 font-mono text-[13px] leading-[1.65] focus-visible:-outline-offset-2">
          <code className="block w-max min-w-full">
            {f.lines.map((line, i) => (
              <span
                key={i}
                data-tone={line.startsWith("+") ? "emerald" : line.startsWith("-") ? "crimson" : undefined}
                className="block px-2.5 data-tone:tone-tint data-tone:text-tone"
              >
                {line || " "}
              </span>
            ))}
          </code>
        </pre>
      </Unfold>
    </figure>
  );
}

const Prose = lazy(() => import("./prose"));

const Body = ({ text }: { text: string }) => (
  <Suspense fallback={<Lines label="Loading the description" />}>
    <Prose text={text} />
  </Suspense>
);

// ---------- Issue ----------

function IssueBody({ item, settled }: { item: ItemOf<"issue">; settled: boolean }) {
  const { issue } = item;
  const { data, failure } = detailOf(useIssueDetail(issue, settled));
  return (
    <Page
      item={item}
      facts={{
        Author: issue.author,
        Updated: <Age iso={issue.updatedAt} />,
        "Assigned to": issue.assignees.join(", "),
        Comments: issue.comments > 0 && <Comments item={issue} />,
        Labels: issue.labels.length > 0 && <Labels labels={issue.labels} />,
      }}
    >
      {failure ? (
        <Missing failure={failure} what="the description" />
      ) : data ? (
        <Body text={data.body || "No description."} />
      ) : (
        <Lines label="Loading the description" />
      )}
    </Page>
  );
}

const Labels = ({ labels }: { labels: Issue["labels"] }) => (
  <ul className="flex flex-wrap gap-x-3 gap-y-1">
    {labels.map((l) => (
      <li key={l.name} className="flex items-center gap-1.5">
        <span aria-hidden className="size-2 shrink-0 rounded-full ring-1 ring-foreground/20" style={{ backgroundColor: `#${l.color}` }} />
        {l.name}
      </li>
    ))}
  </ul>
);

const Lines = ({ label }: { label: string }) => (
  <div aria-busy aria-label={label} className="space-y-2">
    <Skeleton className="h-3.5" />
    <Skeleton className="h-3.5 w-11/12" />
    <Skeleton className="h-3.5 w-2/3" />
  </div>
);

function Facts({ facts, labelled }: { facts: Record<string, ReactNode>; labelled?: boolean }) {
  return (
    <dl
      className={cn(
        "gap-x-4 gap-y-1.5 text-sm @4xl:sticky @4xl:top-9 @4xl:col-start-2 @4xl:row-span-2 @4xl:row-start-1 @4xl:block @4xl:space-y-4 @4xl:self-start",
        labelled ? "grid grid-cols-[auto_1fr]" : "flex flex-wrap items-center",
      )}
    >
      {Object.entries(facts)
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name} className={cn("min-w-0 @4xl:block", labelled && "contents")}>
            <dt className={cn("text-muted-foreground @4xl:not-sr-only @4xl:mb-0.5", !labelled && "sr-only")}>{name}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-[13px]">{children}</span>;

// ---------- Security alert ----------

function AlertBody({ item, settled }: { item: ItemOf<"alert">; settled: boolean }) {
  const { alert, fix } = item;
  const { data, failure } = detailOf(useAlertDetail(alert, settled));
  const { jump } = useWorkbench();
  return (
    <Page
      item={item}
      labelled
      facts={{
        Severity: <SeverityChip severity={alert.severity} />,
        Source: SOURCE[alert.source].label,
        Package: alert.source === "dependabot" && alert.detail && <Mono>{alert.detail}</Mono>,
        // The detail is "tool · path"; the path is below, with its line.
        "Found by": alert.source === "code-scanning" && alert.detail.split(" · ")[0],
        File: data?.path && <Mono>{data.path}</Mono>,
        Affected: data?.affected && <Mono>{data.affected}</Mono>,
        "Fixed in": data?.fixedIn && <Mono>{data.fixedIn}</Mono>,
        Rule: alert.source === "code-scanning" && data?.id && <Mono>{data.id}</Mono>,
        Advisory: alert.source === "dependabot" && data?.id && <Mono>{data.id}</Mono>,
        "Key is": data?.validity !== "unknown" && data?.validity,
        Found: <Age iso={alert.createdAt} verb="Found" />,
      }}
    >
      {failure ? <Missing failure={failure} what="the alert's details" /> : !data && <Lines label="Loading the alert's details" />}
      <section className="max-w-[70ch] space-y-2 text-[17px] leading-7">
        <h3 className="sr-only">What to do</h3>
        <p>{guidance(alert, data?.fixedIn, !!data)}</p>
        {fix && (
          <button
            type="button"
            onClick={() => jump(fix.url)}
            className="cursor-pointer text-left font-medium text-blue underline-offset-4 hover:underline"
          >
            <span className="font-mono text-xs">#{fix.number}</span> {fix.title}
          </button>
        )}
      </section>
      {data?.description && <Body text={data.description} />}
    </Page>
  );
}

function guidance(alert: SecurityAlert, fixedIn: string | undefined, known: boolean): string {
  switch (alert.source) {
    case "secret-scanning":
      return `Revoke the key ${revokeUrl(alert) ? "with its provider" : "where it was issued"} and put a new one in place. Taking it out of the code isn't enough: it stays in the git history.`;
    case "dependabot":
      return fixedIn
        ? `Update ${alert.detail.slice(alert.detail.indexOf("/") + 1)} to ${fixedIn} or later.`
        : known
          ? "No fixed version is out yet. See whether you use the affected part, or replace the package."
          : "Update the package to a fixed version.";
    case "code-scanning":
      return "Fix the code it points to and push. The alert closes itself on the next scan.";
  }
}

// ---------- Branch and activity ----------

function BranchBody({ item }: { item: ItemOf<"branch"> }) {
  const { branch } = item;
  const state = BRANCH_STATE[branch.reason];
  return (
    <Page
      item={item}
      labelled
      facts={{
        State: <Chip tone={state.tone}>{state.words}</Chip>,
        "Pull request": branch.pr ? (
          <a href={branch.pr.url} target="_blank" rel="noreferrer" className="hover:underline">
            <Mono>#{branch.pr.number}</Mono>, {branch.reason}
          </a>
        ) : (
          "None"
        ),
        "Last commit": <Age iso={branch.committedAt} verb="Last commit" />,
        Author: branch.author,
      }}
    >
      <p className="max-w-[70ch] text-[17px] leading-7 text-fg-body">{state.hint}.</p>
    </Page>
  );
}

function EventBody({ item }: { item: ItemOf<"event"> }) {
  const { user, at } = item.event;
  return (
    <Page item={item} facts={{ Seen: <Age iso={at} verb="Seen" /> }}>
      <div className="flex items-center gap-3">
        <img src={user.avatarUrl} alt="" width={40} height={40} className="size-10 rounded-full" />
        <p className="font-medium">{user.login}</p>
      </div>
    </Page>
  );
}

// ---------- Controls ----------

function Controls({ item, detail }: { item: WorkItem; detail?: PrDetail }) {
  const actions = itemActions(item, useWorkbench(), detail);
  // One filled button at most: the way forward.
  const first = actions.find((a) => a.tone === "positive") ?? actions.find((a) => a.tone !== "danger");
  const others = actions.filter((a) => a !== first);
  // An issue has "Ask @claude" there.
  const second = others.length > 1 && item.kind !== "issue" ? (others.find((a) => a.beside) ?? others[0]) : undefined;
  const rest = others.filter((a) => a !== second);
  // A menu of one would only hide it.
  const [third, folded] = rest.length > 1 ? [undefined, rest] : [rest[0], []];
  return (
    <section aria-label="Actions" className="flex flex-wrap items-center gap-2 pt-1">
      {first && (
        <ActionButton
          action={first}
          item={item}
          filled
          size="sm"
          className="px-3.5 has-data-[icon=inline-start]:pr-3.5 has-data-[icon=inline-start]:pl-3"
        />
      )}
      {[second, third].map((a) => a && <ActionButton key={a.id} action={a} item={item} size="sm" />)}
      {item.kind === "issue" && <ClaudeAction issue={item.issue} />}
      {item.mark ? (
        <Button variant="outline" size="sm" onClick={() => unmark(item.id)}>
          Bring back
        </Button>
      ) : (
        item.kind !== "event" && <Snooze item={item} />
      )}
      {folded.length > 0 && <More actions={folded} item={item} />}
    </section>
  );
}

export function snooze(item: WorkItem, until: number) {
  mark(item.id, { kind: "snoozed", until });
  toast({
    tone: "ok",
    text: `Snoozed until ${new Date(until).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" })}, in this browser.`,
    undo: () => unmark(item.id),
  });
}

function Snooze({ item }: { item: WorkItem }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="outline" size="sm">
          Snooze
          <ChevronDown data-icon="inline-end" className="opacity-80" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={4} className={cn(menuContent, "min-w-(--radix-dropdown-menu-trigger-width)")}>
          {SNOOZES.map((s) => (
            <DropdownMenu.Item key={s.label} className={menuItem} onSelect={() => snooze(item, s.until())}>
              {s.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** What you do less often. All of it is on the keys or in the command palette too. */
function More({ actions, item }: { actions: ItemAction[]; item: WorkItem }) {
  const busy = useBusy().has(item.id);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="outline" size="sm" aria-label={`More actions: ${item.title}`}>
          More
          <ChevronDown data-icon="inline-end" className="opacity-80" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content sideOffset={4} className={menuContent}>
          {actions.map((a) => {
            const className = cn(menuItem, a.tone === "danger" && "text-destructive");
            const Icon = a.icon;
            const icon = <Icon aria-hidden className="size-3.5 text-muted-foreground" />;
            return a.href !== undefined ? (
              <DropdownMenu.Item key={a.id} className={className} title={a.hint} asChild>
                <a href={a.href} target="_blank" rel="noreferrer" aria-label={`${a.label} (opens a new tab)`}>
                  {icon}
                  {a.label}
                  {Icon !== ExternalLink && <ExternalLink aria-hidden className="ml-auto size-3.5 text-muted-foreground" />}
                </a>
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item key={a.id} className={className} title={a.hint} disabled={busy} onSelect={a.run}>
                {icon}
                {a.label}
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function InspectorSkeleton() {
  return (
    <div aria-hidden className="mx-auto w-full max-w-184 space-y-5 px-5 py-8 lg:px-10">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-12" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-40" />
      <Skeleton className="h-9" />
      <Skeleton className="h-8" />
    </div>
  );
}
