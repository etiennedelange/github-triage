// The full views behind the navigation: inbox, reviews, my work, security, repositories, activity.

import { cn } from "cn";
import { Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { SNOOZES } from "@/client/marks";

import {
  INBOX_VIEWS,
  inboxItems,
  isMine,
  isReview,
  plural,
  repoHealth,
  SEVERITIES,
  SEVERITY_LABEL,
  type InboxView,
} from "../domain/triage";
import type { Item, Severity } from "../domain/types";
import { useRoute } from "../route";
import { dismiss, markReviewed, openDetail, restore, seen, snooze, useView } from "../state";
import { ActivityRow, BranchRow, PulseBars } from "./panels";
import { Age, AlertsUnchecked, Badge, Button, Empty, MenuContent, MenuItem, MenuRoot, MenuTrigger, Skeleton } from "./primitives";
import { StoryRow } from "./rows";

const Page = ({ children }: { children: ReactNode }) => <div className="@container max-w-6xl px-4 pt-4 pb-14 sm:px-7">{children}</div>;

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="pt-6">
      <div className="flex items-baseline gap-3 border-b border-rule-strong pb-2">
        <h2 className="font-serif text-[22px] font-semibold tracking-[-0.015em]">{title}</h2>
        {note && <span className="text-[13px] text-soft">{note}</span>}
      </div>
      {children}
    </section>
  );
}

const Rows = ({ items, empty }: { items: Item[]; empty: string }) => {
  const { loading } = useView();
  if (loading) return <Skeleton rows={5} />;
  if (!items.length) return <Empty title={empty} />;
  return (
    <ul>
      {items.map((i) => (
        <StoryRow key={i.id} item={i} reason />
      ))}
    </ul>
  );
};

// --- Inbox ---

type Filters = { q: string; kind: string; severity: string; age: string; sort: string };
const NO_FILTERS: Filters = { q: "", kind: "", severity: "", age: "", sort: "priority" };

function Choice({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-9 rounded-md border border-rule-strong bg-canvas px-2.5 text-sm text-soft hover:text-ink pointer-coarse:h-11",
        value && label !== "Sort" && "border-orange text-ink",
      )}
    >
      {options.map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
}

function filterItems(items: Item[], f: Filters, now: number) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const days = (i: Item) => (now - Date.parse(i.at)) / 86_400_000;
  const found = items.filter(
    (i) =>
      words.every((w) => i.search.includes(w)) &&
      (!f.kind || i.kind === f.kind) &&
      (!f.severity || (i.kind === "alert" && i.alert.severity === f.severity)) &&
      (!f.age || (f.age === "day" ? days(i) <= 1 : days(i) >= Number(f.age))),
  );
  if (f.sort === "newest") return found.toSorted((a, b) => b.at.localeCompare(a.at));
  if (f.sort === "oldest") return found.toSorted((a, b) => a.at.localeCompare(b.at));
  return found;
}

/** j and k, or the arrows, move between rows while one has focus. */
function moveFocus(e: React.KeyboardEvent) {
  const by = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key];
  if (!by || !(e.target instanceof HTMLElement) || !e.target.matches("[data-row]")) return;
  e.preventDefault();
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-row]")];
  rows[rows.indexOf(e.target) + by]?.focus();
}

export function InboxPage() {
  const { items, marks, now, loading, data } = useView();
  const { inbox: view } = useRoute();
  const [filters, setFilters] = useState(NO_FILTERS);
  const [picked, setPicked] = useState<string[]>([]);
  const change = (c: Partial<Filters>) => setFilters((f) => ({ ...f, ...c }));
  const inView = inboxItems(items, view, marks, now);
  const list = filterItems(inView, filters, now);
  const chosen = list.filter((i) => picked.includes(i.id)).map((i) => i.id);
  const filtered = Boolean(filters.q || filters.kind || filters.severity || filters.age);
  const aside = view === "snoozed" || view === "done";
  const act = (run: (ids: string[]) => void) => {
    run(chosen);
    setPicked([]);
  };
  const views: [InboxView, string][] = [
    ...(Object.entries(INBOX_VIEWS) as [keyof typeof INBOX_VIEWS, { label: string }][]).map(([id, v]): [InboxView, string] => [
      id,
      v.label,
    ]),
    ["snoozed", "Snoozed"],
    ["done", "Reviewed and dismissed"],
  ];
  return (
    <Page>
      <nav aria-label="Inbox views" className="flex flex-wrap gap-1.5">
        {views.map(([id, label]) => {
          const n = inboxItems(items, id, marks, now).length;
          const unchecked = id === "security" && data.alerts === null;
          return (
            <a
              key={id}
              href={id === "all" ? "#inbox" : `#inbox-${id}`}
              aria-current={id === view ? "true" : undefined}
              onClick={() => setPicked([])}
              className="inline-flex h-8 items-center gap-2 rounded-full border border-rule px-3 text-[13px] text-soft hover:border-soft hover:text-ink aria-[current]:border-orange aria-[current]:bg-orange/10 aria-[current]:text-ink pointer-coarse:h-11"
            >
              {label}
              {!loading && <span className="font-mono text-xs">{unchecked ? "–" : n}</span>}
            </a>
          );
        })}
      </nav>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-b pb-4">
        <label className="relative min-w-48 flex-1">
          <span className="sr-only">Filter this list</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => change({ q: e.target.value })}
            placeholder="Filter by title, repository, author or label"
            className="h-9 w-full rounded-md border border-rule-strong bg-canvas pr-3 pl-9 placeholder:text-faint pointer-coarse:h-11 pointer-coarse:text-base"
          />
        </label>
        <Choice
          label="Type"
          value={filters.kind}
          onChange={(kind) => change({ kind })}
          options={[
            ["", "Any type"],
            ["pr", "Pull requests"],
            ["issue", "Issues"],
            ["alert", "Alerts"],
          ]}
        />
        <Choice
          label="Severity"
          value={filters.severity}
          onChange={(severity) => change({ severity })}
          options={[["", "Any severity"], ...SEVERITIES.map((s): [string, string] => [s, SEVERITY_LABEL[s]])]}
        />
        <Choice
          label="Age"
          value={filters.age}
          onChange={(age) => change({ age })}
          options={[
            ["", "Any age"],
            ["day", "Active in the last day"],
            ["2", "Quiet for 2 days or more"],
            ["14", "Quiet for 14 days or more"],
          ]}
        />
        <Choice
          label="Sort"
          value={filters.sort}
          onChange={(sort) => change({ sort })}
          options={[
            ["priority", "Most urgent first"],
            ["newest", "Newest first"],
            ["oldest", "Oldest first"],
          ]}
        />
        {filtered && (
          <Button look="ghost" onClick={() => setFilters({ ...NO_FILTERS, sort: filters.sort })}>
            <X aria-hidden className="size-4" /> Clear filters
          </Button>
        )}
      </div>
      {!loading && list.length > 0 && (
        <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-soft">
          <label className="flex items-center gap-3 py-2">
            <input
              type="checkbox"
              className="size-4 accent-orange"
              checked={chosen.length === list.length}
              ref={(el) => {
                if (el) el.indeterminate = chosen.length > 0 && chosen.length < list.length;
              }}
              onChange={(e) => setPicked(e.target.checked ? list.map((i) => i.id) : [])}
            />
            {chosen.length ? `${chosen.length} selected` : plural(list.length, "item")}
          </label>
          {chosen.length > 0 &&
            (aside ? (
              <Button className="h-8" onClick={() => act(restore)}>
                Put back in my queue
              </Button>
            ) : (
              <>
                <MenuRoot>
                  <MenuTrigger asChild>
                    <Button className="h-8">Snooze</Button>
                  </MenuTrigger>
                  <MenuContent align="start">
                    {SNOOZES.map((s) => (
                      <MenuItem key={s.label} onSelect={() => act((ids) => snooze(ids, s.until(), s.label))}>
                        {s.label}
                      </MenuItem>
                    ))}
                  </MenuContent>
                </MenuRoot>
                <Button className="h-8" onClick={() => act(markReviewed)}>
                  Mark as reviewed
                </Button>
                <Button className="h-8" onClick={() => act(dismiss)}>
                  Dismiss
                </Button>
                <span className="text-xs text-faint">Only changes your queue, not GitHub</span>
              </>
            ))}
        </div>
      )}
      {loading ? (
        <Skeleton rows={7} />
      ) : list.length ? (
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-static-element-interactions
        <ul onKeyDown={moveFocus} className="border-t">
          {list.map((i) => (
            <StoryRow
              key={i.id}
              item={i}
              reason
              lead={
                <input
                  type="checkbox"
                  aria-label={`Select ${i.title}`}
                  className="relative z-10 mt-2 size-4 shrink-0 accent-orange @lg:mt-0"
                  checked={picked.includes(i.id)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, i.id] : p.filter((id) => id !== i.id)))}
                />
              }
            />
          ))}
        </ul>
      ) : view === "security" && data.alerts === null ? (
        <AlertsUnchecked />
      ) : filtered ? (
        <Empty title="Nothing matches these filters">
          <button type="button" className="underline underline-offset-4" onClick={() => setFilters(NO_FILTERS)}>
            Clear the filters
          </button>{" "}
          to see {plural(inView.length, "item")}.
        </Empty>
      ) : (
        <Empty title={aside ? "Nothing here" : "Nothing needs you here"}>
          {view === "snoozed"
            ? "Snooze an item from its menu and it waits here until its time."
            : view === "done"
              ? "Items you review or dismiss go here, so you can bring them back."
              : null}
        </Empty>
      )}
    </Page>
  );
}

// --- The rest ---

export function ReviewsPage() {
  const { active, data } = useView();
  const waiting = active.filter(isReview);
  const own = active.filter((i) => i.kind === "pr" && i.mine);
  const others = active.filter((i) => i.kind === "pr" && !i.mine && !i.reviewRequested);
  return (
    <Page>
      <Group title="Waiting for you" note="Someone asked for your review">
        <Rows items={waiting} empty="Nobody is waiting for your review." />
      </Group>
      <Group title="Reviews of your work" note={`Pull requests opened by ${data.viewer}`}>
        <Rows items={own} empty="You have no open pull requests." />
      </Group>
      <Group title="Other open pull requests">
        <Rows items={others} empty="No other pull requests are open." />
      </Group>
    </Page>
  );
}

export function MyWorkPage() {
  const { active } = useView();
  const mine = active.filter(isMine);
  return (
    <Page>
      <Group title="Your pull requests">
        <Rows items={mine.filter((i) => i.kind === "pr")} empty="You have no open pull requests." />
      </Group>
      <Group title="Assigned to you">
        <Rows items={mine.filter((i) => i.kind === "issue")} empty="No issues are assigned to you." />
      </Group>
    </Page>
  );
}

export function SecurityPage() {
  const { active, data, loading } = useView();
  const [source, setSource] = useState("");
  const alerts = active.filter((i) => i.kind === "alert" && (!source || i.alert.source === source));
  const of = (s: Severity) => alerts.filter((i) => i.kind === "alert" && i.alert.severity === s);
  if (loading)
    return (
      <Page>
        <Skeleton rows={6} />
      </Page>
    );
  if (data.alerts === null)
    return (
      <Page>
        <AlertsUnchecked />
      </Page>
    );
  return (
    <Page>
      <Choice
        label="Source"
        value={source}
        onChange={setSource}
        options={[["", "All sources"], ...["Secret scanning", "Code scanning", "Dependabot"].map((s): [string, string] => [s, s])]}
      />
      {alerts.length === 0 && (
        <Empty title={source ? `No open alerts from ${source}` : "No open alerts"}>Every repository was checked.</Empty>
      )}
      {SEVERITIES.filter((s) => of(s).length).map((s) => (
        <Group key={s} title={SEVERITY_LABEL[s]} note={plural(of(s).length, "alert")}>
          <Rows items={of(s)} empty="" />
        </Group>
      ))}
    </Page>
  );
}

export function RepositoriesPage() {
  const { data, items, loading } = useView();
  if (loading)
    return (
      <Page>
        <Skeleton rows={5} />
      </Page>
    );
  return (
    <Page>
      <ul className="border-t">
        {data.repos.map((repo) => {
          const health = repoHealth(repo.id, data, items);
          const n = (kind: Item["kind"]) => items.filter((i) => i.repo === repo.id && i.kind === kind).length;
          return (
            <li
              key={repo.id}
              className="row-hover grid gap-x-6 gap-y-2 border-b py-4 @2xl:grid-cols-[minmax(0,1fr)_auto_7rem] @2xl:items-center"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    type="button"
                    onClick={() => openDetail({ type: "repo", id: repo.id })}
                    className="font-mono text-[15px] after:absolute after:inset-0"
                  >
                    {repo.id}
                  </button>
                  <Badge tone={health.tone}>{health.label}</Badge>
                </div>
                <p className="mt-1 text-[13px] text-soft">{health.why}</p>
              </div>
              <p className="flex flex-wrap gap-x-4 text-[13px] text-soft">
                <span>{plural(n("pr"), "pull request")}</span>
                <span>{plural(n("issue"), "issue")}</span>
                <span>{data.alerts ? plural(n("alert"), "alert") : "alerts not checked"}</span>
              </p>
              <div className="flex items-center justify-between gap-3 text-soft">
                <PulseBars repo={repo} />
                <Age at={repo.lastActivityAt} />
              </div>
            </li>
          );
        })}
      </ul>
      <Group title="Stale branches" note="Merged, closed or untouched for 14 days">
        {data.branches.length ? (
          <ul>
            {data.branches.map((b) => (
              <BranchRow key={b.repo + b.name} branch={b} />
            ))}
          </ul>
        ) : (
          <Empty title="No branches to clean up" />
        )}
      </Group>
    </Page>
  );
}

export function ActivityPage() {
  const { data, loading, now } = useView();
  const read = seen.useValue();
  const [stars, setStars] = useState(true);
  const events = data.activity.filter((e) => stars || e.kind !== "star").toSorted((a, b) => b.at.localeCompare(a.at));
  const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const today = day(new Date(now).toISOString());
  const byDay = Map.groupBy(events, (e) => day(e.at));
  const unread = events.some((e) => !read.includes(e.id));
  if (loading)
    return (
      <Page>
        <Skeleton rows={7} />
      </Page>
    );
  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-9 items-center gap-2.5 text-soft">
          <input type="checkbox" className="size-4 accent-orange" checked={stars} onChange={(e) => setStars(e.target.checked)} />
          Show stars
        </label>
        <Button disabled={!unread} onClick={() => seen.set((s) => [...new Set([...s, ...data.activity.map((e) => e.id)])])}>
          Mark all as read
        </Button>
      </div>
      {!events.length && <Empty title="Nothing has happened here lately" />}
      {[...byDay].map(([title, list]) => (
        <Group key={title} title={title === today ? "Today" : title}>
          <ul>
            {list.map((e) => (
              <ActivityRow key={e.id} event={e} withRepo />
            ))}
          </ul>
        </Group>
      ))}
    </Page>
  );
}
