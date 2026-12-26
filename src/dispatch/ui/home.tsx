// The front page: the briefing on the left, your current workspace on the right.

import { cn } from "cn";
import type { ReactNode } from "react";

import { inboxItems, isBlocked, isReview, leadStory, signals } from "../domain/triage";
import type { Item, Tone } from "../domain/types";
import { activeWorkspace } from "../domain/workspaces";
import { go } from "../route";
import { openItem, useView, workspaces } from "../state";
import { ActivityRow, PanelGrid, PulseRow } from "./panels";
import { Button, Empty, Skeleton, TextLink } from "./primitives";
import { StoryRow } from "./rows";
import { WorkspaceTabs } from "./workbench";

function Lead() {
  const { active, data, loading } = useView();
  if (loading)
    return (
      <div role="status" aria-label="Loading the top story" className="animate-pulse space-y-3 py-9">
        <div className="h-10 w-11/12 rounded bg-raised" />
        <div className="h-10 w-3/5 rounded bg-raised" />
        <div className="h-4 w-4/5 rounded bg-surface" />
      </div>
    );
  const { headline, body, action } = leadStory(active, data.alerts !== null);
  return (
    <section aria-label="Top story" className="py-8">
      <h2 className="headline text-[clamp(2rem,1.4rem+1.7vw,2.9rem)]">{headline}</h2>
      <p className="mt-3.5 max-w-[62ch] font-serif text-[18px] leading-normal text-soft">{body}</p>
      {action && (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
          <Button look="solid" onClick={() => (action.item ? openItem(action.item) : go(action.href.slice(1)))}>
            {action.label}
          </Button>
          {action.item && <TextLink href={action.href}>See them all</TextLink>}
        </div>
      )}
    </section>
  );
}

function Metrics() {
  const { active, marks, now, loading, data } = useView();
  const count = (view: Parameters<typeof inboxItems>[1]) => inboxItems(active, view, marks, now).length;
  const metrics: { label: string; n: number | null; tone: Tone; href: string }[] = [
    {
      label: "Critical alerts",
      n: data.alerts && active.filter((i) => i.kind === "alert" && i.alert.severity === "critical").length,
      tone: "red",
      href: "#security",
    },
    { label: "Reviews pending", n: count("reviews"), tone: "violet", href: "#reviews" },
    { label: "Changes requested", n: count("changes"), tone: "amber", href: "#inbox-changes" },
    { label: "Ready to merge", n: count("ready"), tone: "green", href: "#inbox-ready" },
  ];
  return (
    <dl className="grid grid-cols-2 border-y @lg:grid-cols-4">
      {metrics.map(({ label, n, tone, href }, i) => (
        <div
          key={label}
          className={cn(
            "relative flex flex-col-reverse py-4 pl-4 hover:bg-surface @lg:border-l",
            i % 2 === 1 && "border-l",
            i > 1 && "border-t @lg:border-t-0",
            i === 0 && "@lg:border-l-0",
          )}
        >
          <dt>
            <a href={href} className="text-[13px] text-soft after:absolute after:inset-0">
              {label}
            </a>
          </dt>
          <dd data-tone={n ? tone : "plain"} className="font-serif text-[44px] leading-none font-medium text-tone">
            {loading ? <span className="text-rule-strong">–</span> : n === null ? <span className="text-[19px]">Not checked</span> : n}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Section({
  title,
  note,
  children,
  more,
}: {
  title: string;
  note?: string;
  children: ReactNode;
  more?: { href: string; label: string };
}) {
  const { loading } = useView();
  return (
    <section aria-label={title} className="pt-7">
      <div className="flex items-baseline justify-between border-b border-rule-strong pb-2">
        <h2 className="font-serif text-[22px] font-semibold tracking-[-0.015em]">{title}</h2>
        {note && !loading && <span className="text-[13px] text-soft">{note}</span>}
      </div>
      {loading ? <Skeleton rows={3} /> : children}
      {more && !loading && (
        <TextLink href={more.href} className="mt-3 inline-block text-[13px]">
          {more.label}
        </TextLink>
      )}
    </section>
  );
}

const Stories = ({ items, empty }: { items: Item[]; empty: string }) =>
  items.length ? (
    <ul>
      {items.map((i) => (
        <StoryRow key={i.id} item={i} />
      ))}
    </ul>
  ) : (
    <Empty title={empty} />
  );

export function HomePage() {
  const { active, data } = useView();
  const shown = new Set(activeWorkspace(workspaces.useValue()).panels.map((p) => p.kind));
  const reviews = active.filter(isReview);
  const blocked = active.filter(isBlocked);
  return (
    <div className="grid xl:grid-cols-[minmax(0,9fr)_minmax(0,11fr)]">
      <div className="@container px-4 pb-10 sm:px-7">
        <Lead />
        <Metrics />
        <Section
          title="The review desk"
          note={`${reviews.length} incoming`}
          more={reviews.length > 3 ? { href: "#reviews", label: "All incoming reviews" } : undefined}
        >
          <Stories items={reviews.slice(0, 3)} empty="Nobody is waiting for your review." />
        </Section>
        <Section
          title="What’s blocking progress"
          note={`${blocked.length} blocked`}
          more={blocked.length > 3 ? { href: "#inbox-everything", label: "Everything open" } : undefined}
        >
          <Stories items={blocked.slice(0, 3)} empty="No failing checks or merge conflicts." />
        </Section>
        {/* The briefing always covers these two; they move here when your workspace leaves them out. */}
        {!shown.has("pulse") && (
          <Section title="Repository pulse">
            <ul>
              {data.repos.map((r) => (
                <PulseRow key={r.id} repo={r} />
              ))}
            </ul>
          </Section>
        )}
        {!shown.has("activity") && (
          <Section title="Latest signals" more={{ href: "#activity", label: "Full journal" }}>
            <ul>
              {signals(data.activity)
                .slice(0, 4)
                .map((e) => (
                  <ActivityRow key={e.id} event={e} withRepo />
                ))}
            </ul>
          </Section>
        )}
      </div>
      <div className="min-w-0 border-t px-4 pt-3 pb-10 sm:px-7 xl:border-t-0 xl:border-l xl:px-5">
        <WorkspaceTabs>
          <TextLink href="#workbench" className="text-[13px]">
            Open workbench
          </TextLink>
        </WorkspaceTabs>
        <PanelGrid />
      </div>
    </div>
  );
}
