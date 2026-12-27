import {
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  GitMerge,
  Star,
  UserPlus,
  Eye,
  X,
  type LucideIcon,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";

import { useAlertDetail, useIssueDetail, usePrDetail } from "@/client/api";
import { mark, SNOOZES, unmark } from "@/client/marks";
import { toast } from "@/client/toasts";
import { AppLink, filterHref } from "@/client/url";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Activity } from "@/lib/github/activity";
import type { CheckOutcome, CheckSummary, DiffFile, PrDetail } from "@/lib/github/detail";
import type { Failure, Result } from "@/lib/github/result";
import type { SecurityAlert } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { ItemOf, WorkItem } from "@/lib/workbench";

import { Age, BRANCH_STATE, Chip, CiChip, DiffStat, PrStateChip, SeverityChip, SOURCE, RepoName } from "./chips";
import { ClaudeAction, ClaudeStatusPill } from "./claude";
import { useWorkbench } from "./context";
import { menuContent, menuItem } from "./filter-menus";
import { ActionButton, itemActions, revokeUrl } from "./item-actions";
import type { Loaded } from "./loaded";
import { Comments } from "./row";

/** `settled`: you've stopped on this item, so it's worth asking GitHub about. */
export function Inspector({ settled, activity }: { settled: boolean; activity: Loaded<Activity> }) {
  const { active } = useWorkbench();
  return (
    <>
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 2xl:px-7">
        {active ? (
          <article key={active.id} aria-label="Selected item" className="space-y-5">
            <Title item={active} />
            <Detail item={active} settled={settled} />
          </article>
        ) : (
          <p className="py-16 text-center text-sm text-muted-foreground">Select an item to see it here.</p>
        )}
      </div>
      <RecentActivity activity={activity} />
    </>
  );
}

const TYPE: Record<WorkItem["kind"], string> = { pr: "PR", issue: "Issue", alert: "Alert", branch: "Branch", event: "Activity" };

function Title({ item }: { item: WorkItem }) {
  const { close } = useWorkbench();
  const number =
    item.kind === "pr" ? item.pr.number : item.kind === "issue" ? item.issue.number : item.kind === "alert" ? item.alert.number : undefined;
  return (
    <header className="space-y-2.5">
      <div className="flex min-w-0 items-center gap-2 pb-1 text-sm">
        <p className="shrink-0 whitespace-nowrap text-muted-foreground">
          {TYPE[item.kind]}
          {number !== undefined && <span className="font-mono text-foreground"> #{number}</span>}
        </p>
        <span className="ml-auto min-w-0">{item.repo && <RepoName repo={item.repo} />}</span>
        <a
          href={item.url}
          target="_blank"
          rel="noreferrer"
          aria-label="Open on GitHub"
          title="Open on GitHub (o)"
          className="-my-1 grid size-6 shrink-0 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <ExternalLink aria-hidden className="size-3.5" />
        </a>
        {/* On small screens the panel has its own. */}
        <button
          type="button"
          onClick={close}
          aria-label="Close"
          title="Close (Esc)"
          className="-my-1 -ml-1 grid size-6 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground max-xl:hidden"
        >
          <X aria-hidden className="size-3.5" />
        </button>
      </div>
      <h2
        className={cn(
          "text-2xl leading-[1.25] font-semibold tracking-[-0.015em] break-words",
          item.kind === "branch" && "font-mono text-base tracking-normal",
        )}
      >
        {item.title}
      </h2>
    </header>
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

const Byline = ({ children }: { children: ReactNode }) => (
  <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">{children}</p>
);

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
  const { data, failure } = detailOf(usePrDetail(pr, settled));
  return (
    <>
      <div className="space-y-2.5">
        <Byline>
          <span className="text-foreground">{pr.author}</span>
          <Age iso={pr.updatedAt} stale />
          <DiffStat pr={pr} />
          {data && (
            <>
              {data.files} {data.files === 1 ? "file" : "files"}
            </>
          )}
          {pr.comments > 0 && (
            <>
              <Comments item={pr} />
            </>
          )}
        </Byline>
        <div className="flex flex-wrap gap-x-3">
          <PrStateChip pr={pr} mine={mine} asked={item.home === "review"} />
          <CiChip state={pr.checks} />
          {pr.claude && <ClaudeStatusPill status={pr.claude} />}
        </div>
        {data && (
          <p className="truncate font-mono text-xs text-muted-foreground" title={`${data.head} into ${data.base}`}>
            {data.head} into {data.base}
          </p>
        )}
      </div>
      <Controls item={item} detail={data} />
      {failure ? (
        <Missing failure={failure} what="the diff and checks" />
      ) : data ? (
        <>
          {data.checks && <Checks checks={data.checks} url={`${pr.url}/checks`} />}
          <Diff files={data.diff} total={data.files} url={`${pr.url}/files`} />
          {data.body && <Body text={data.body} />}
        </>
      ) : (
        <div aria-busy aria-label="Loading the diff" className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-36" />
        </div>
      )}
    </>
  );
}

const OUTCOME: Record<CheckOutcome, { icon: LucideIcon; className: string; words: string }> = {
  passed: { icon: CircleCheck, className: "text-emerald", words: "passed" },
  failed: { icon: CircleX, className: "text-crimson", words: "failed" },
  pending: { icon: CircleDashed, className: "text-muted-foreground", words: "running" },
};

function Checks({ checks, url }: { checks: CheckSummary; url: string }) {
  const { total, passed, notable, partial } = checks;
  return (
    <section aria-label="Checks" className="space-y-1.5 text-sm">
      <a href={url} target="_blank" rel="noreferrer" className="font-medium hover:underline">
        {/* A ratio only when every check was counted. */}
        {partial ? `${total} checks` : `${passed}/${total} checks passed`}
      </a>
      {notable.length > 0 && (
        <ul className="space-y-1 text-[13px]">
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
      )}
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
        <figure key={f.path} className="overflow-hidden rounded-md border bg-background">
          <figcaption className="flex items-center gap-2 border-b px-2.5 py-1.5 font-mono text-xs">
            {/* The end of a path says the most, so that's what stays when it's cut. */}
            <span className="min-w-0 truncate text-muted-foreground [direction:rtl]" title={f.path}>
              <bdi>{f.path}</bdi>
            </span>
            <span className="ml-auto shrink-0">
              <span className="text-emerald">+{f.additions}</span> <span className="text-crimson">-{f.deletions}</span>
            </span>
          </figcaption>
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
        </figure>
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

const Body = ({ text }: { text: string }) => (
  <p className="max-w-[68ch] text-base leading-7 break-words whitespace-pre-line text-fg-body">{text}</p>
);

// ---------- Issue ----------

function IssueBody({ item, settled }: { item: ItemOf<"issue">; settled: boolean }) {
  const { issue } = item;
  const { data, failure } = detailOf(useIssueDetail(issue, settled));
  return (
    <>
      <Byline>
        <span className="text-foreground">{issue.author}</span>
        <Age iso={issue.updatedAt} />
        {issue.comments > 0 && (
          <>
            <Comments item={issue} />
          </>
        )}
      </Byline>
      {issue.labels.length > 0 && (
        <ul aria-label="Labels" className="flex flex-wrap gap-x-3 gap-y-1">
          {issue.labels.map((l) => (
            <li key={l.name} className="flex min-h-5.5 items-center gap-1.5 text-[13px]">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full ring-1 ring-foreground/20"
                style={{ backgroundColor: `#${l.color}` }}
              />
              {l.name}
            </li>
          ))}
        </ul>
      )}
      {issue.assignees.length > 0 && <Facts facts={{ "Assigned to": issue.assignees.join(", ") }} />}
      <Controls item={item} />
      {failure ? (
        <Missing failure={failure} what="the description" />
      ) : data ? (
        <Body text={data.body || "No description."} />
      ) : (
        <Lines label="Loading the description" />
      )}
    </>
  );
}

const Lines = ({ label }: { label: string }) => (
  <div aria-busy aria-label={label} className="space-y-2">
    <Skeleton className="h-3.5" />
    <Skeleton className="h-3.5 w-11/12" />
    <Skeleton className="h-3.5 w-2/3" />
  </div>
);

function Facts({ facts }: { facts: Record<string, ReactNode> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
      {Object.entries(facts)
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-xs">{children}</span>;

// ---------- Security alert ----------

function AlertBody({ item, settled }: { item: ItemOf<"alert">; settled: boolean }) {
  const { alert, fix } = item;
  const { data, failure } = detailOf(useAlertDetail(alert, settled));
  const { jump } = useWorkbench();
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3">
        <SeverityChip severity={alert.severity} />
        <Chip tone="slate">{SOURCE[alert.source].label}</Chip>
      </div>
      <Facts
        facts={{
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
      />
      {failure ? <Missing failure={failure} what="the alert's details" /> : !data && <Lines label="Loading the alert's details" />}
      <section className="space-y-1 text-[15px] leading-snug">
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
      <Controls item={item} />
      {data?.description && <Body text={data.description} />}
    </>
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
    <>
      <Chip tone={state.tone}>{state.words}</Chip>
      <Facts
        facts={{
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
      />
      <p className="text-sm text-muted-foreground">{state.hint}.</p>
      <Controls item={item} />
    </>
  );
}

function EventBody({ item }: { item: ItemOf<"event"> }) {
  const { user, at } = item.event;
  return (
    <>
      <div className="flex items-center gap-3">
        <img src={user.avatarUrl} alt="" width={40} height={40} className="size-10 rounded-full" />
        <div className="text-[13px]">
          <p className="font-medium">{user.login}</p>
          <p className="text-muted-foreground">
            <Age iso={at} verb="Seen" />
          </p>
        </div>
      </div>
      <Controls item={item} />
    </>
  );
}

// ---------- Controls ----------

function Controls({ item, detail }: { item: WorkItem; detail?: PrDetail }) {
  const actions = itemActions(item, useWorkbench(), detail);
  // One filled button at most: the way forward.
  const first = actions.find((a) => a.tone === "positive") ?? actions.find((a) => a.tone !== "danger");
  const rest = actions.filter((a) => a !== first);
  return (
    <section aria-label="Actions" className="flex flex-wrap items-center gap-2 not-last:border-b not-last:pb-5">
      {first && (
        <ActionButton
          action={first}
          item={item}
          filled
          size="sm"
          className="px-3.5 has-data-[icon=inline-start]:pr-3.5 has-data-[icon=inline-start]:pl-3"
        />
      )}
      {rest.map((a) => (
        <ActionButton key={a.id} action={a} item={item} size="sm" />
      ))}
      {item.kind === "issue" && <ClaudeAction issue={item.issue} />}
      {item.mark ? (
        <Button variant="outline" size="sm" onClick={() => unmark(item.id)}>
          Bring back
        </Button>
      ) : (
        item.kind !== "event" && <Snooze item={item} />
      )}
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

// ---------- Recent activity ----------

const EVENTS_SHOWN = 4;
const names = (list: string[]) =>
  list.length > 3 ? `${list.slice(0, 2).join(", ")} and ${list.length - 2} others` : list.join(", ").replace(/, ([^,]*)$/, " and $1");

/** Passive news: who starred, watched or followed, and what became ready to merge. */
function RecentActivity({ activity }: { activity: Loaded<Activity> }) {
  const { items, jump } = useWorkbench();
  const data = activity.state === "ok" ? activity.data : undefined;
  // One line per repo and kind: three stars on a repo are one piece of news.
  const lines = new Map<string, { icon: LucideIcon; who: string[]; what: ReactNode; at: string }>();
  for (const e of data?.events ?? []) {
    const repo = e.kind === "follow" ? "" : e.repo;
    const line = lines.get(`${e.kind} ${repo}`);
    if (line) line.who.push(e.user.login);
    else
      lines.set(`${e.kind} ${repo}`, {
        icon: { star: Star, watch: Eye, follow: UserPlus }[e.kind],
        who: [e.user.login],
        what:
          e.kind === "follow" ? (
            "followed you"
          ) : (
            <>
              {e.kind === "star" ? "starred" : "started watching"} <Mono>{repo}</Mono>
            </>
          ),
        at: e.at,
      });
  }
  const news = [
    ...[...lines.values()].map((l) => ({
      key: `${l.at}${l.who[0]}`,
      at: l.at,
      icon: l.icon,
      text: (
        <>
          {names(l.who)} {l.what}
        </>
      ),
      id: undefined,
    })),
    ...[...items.values()].flatMap((i) =>
      i.kind === "pr" && i.queue === "merge"
        ? [
            {
              key: i.id,
              at: i.pr.updatedAt,
              icon: GitMerge,
              text: (
                <>
                  Ready to merge: <Mono>#{i.pr.number}</Mono> {i.title}
                </>
              ),
              id: i.id,
            },
          ]
        : [],
    ),
  ]
    .toSorted((a, b) => b.at.localeCompare(a.at))
    .slice(0, EVENTS_SHOWN);
  return (
    // Folded: it's news, not work, and what you're reading needs the room.
    <details className="group/news shrink-0 border-t text-[13px] text-muted-foreground">
      <summary className="flex h-11 cursor-pointer list-none items-center gap-2 px-5 hover:text-foreground focus-visible:-outline-offset-2 2xl:px-7 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-3.5 transition-transform group-open/news:rotate-90 motion-reduce:transition-none" />
        Recent activity
      </summary>
      <div className="space-y-2 px-5 pb-4 2xl:px-7">
        {activity.state === "pending" ? (
          <Lines label="Loading recent activity" />
        ) : news.length ? (
          <ul className="text-[13px] text-muted-foreground">
            {news.map(({ key, icon: Icon, text, at, id }) => (
              <li key={key} className="flex min-h-6 items-center gap-2">
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {id ? (
                  <button
                    type="button"
                    onClick={() => jump(id)}
                    className="h-6 min-w-0 cursor-pointer truncate rounded-sm text-left hover:text-foreground hover:underline focus-visible:-outline-offset-2"
                  >
                    {text}
                  </button>
                ) : (
                  <span className="min-w-0 truncate">{text}</span>
                )}
                <span className="ml-auto shrink-0">
                  <Age iso={at} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted-foreground">
            {activity.state === "failed" ? "Couldn't load stars and followers." : "Nothing new."}
          </p>
        )}
        {data && (
          <p className="text-[13px] text-muted-foreground">
            {data.stars.toLocaleString()} {data.stars === 1 ? "star" : "stars"}, {data.watchers.toLocaleString()}{" "}
            {data.watchers === 1 ? "watcher" : "watchers"}, {data.followers.toLocaleString()}{" "}
            {data.followers === 1 ? "follower" : "followers"}
          </p>
        )}
        <AppLink href={filterHref({ queue: "activity" })} className="inline-block py-1 hover:text-foreground hover:underline">
          See all
        </AppLink>
      </div>
    </details>
  );
}

export function InspectorSkeleton() {
  return (
    <div aria-hidden className="space-y-4 p-4">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-12" />
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-40" />
      <Skeleton className="h-9" />
      <Skeleton className="h-8" />
    </div>
  );
}
