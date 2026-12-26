// One row for pull requests, issues and alerts, so the same thing always reads the same way.

import { cn } from "cn";
import { Bell, CheckCheck, CircleDot, EllipsisVertical, EyeOff, GitPullRequest, Pin, PinOff, RotateCcw, ShieldAlert } from "lucide-react";
import type { ReactNode } from "react";

import { SNOOZES } from "@/client/marks";

import { placement } from "../domain/triage";
import type { Item } from "../domain/types";
import { confirming, dismiss, markReviewed, mutationsFor, openItem, restore, snooze, togglePin, useView } from "../state";
import {
  Age,
  Avatar,
  Badge,
  Diff,
  Dot,
  IconButton,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuLine,
  MenuRoot,
  MenuSub,
  MenuTrigger,
} from "./primitives";

export const KIND_ICON = { pr: GitPullRequest, issue: CircleDot, alert: ShieldAlert };
export const KIND_LABEL = { pr: "Pull request", issue: "Issue", alert: "Security alert" };
export const numberOf = (item: Item) => (item.kind === "pr" ? item.pr.number : item.kind === "issue" ? item.issue.number : undefined);
const authorOf = (item: Item) => (item.kind === "pr" ? item.pr.author : item.kind === "issue" ? item.issue.author : undefined);

/** Your own marks first, then what changes GitHub, under headings that say which is which. */
export function ItemMenu({ item, children }: { item: Item; children?: ReactNode }) {
  const { marks, now, data, canAct } = useView();
  const where = placement(item.id, marks, now);
  const pinned = marks[item.id]?.pinned;
  return (
    <MenuRoot>
      <MenuTrigger asChild>
        {children ?? <IconButton icon={EllipsisVertical} label={`Actions for ${item.title}`} className="relative z-10 size-7" />}
      </MenuTrigger>
      <MenuContent className="w-64">
        <MenuItem onSelect={() => openItem(item.id)}>Show details</MenuItem>
        <MenuLine />
        <MenuLabel>Only for you, in this browser</MenuLabel>
        <MenuItem icon={pinned ? PinOff : Pin} onSelect={() => togglePin(item.id)}>
          {pinned ? "Unpin" : "Pin to the top"}
        </MenuItem>
        {where === "active" ? (
          <>
            <MenuSub icon={Bell} label="Snooze">
              {SNOOZES.map((s) => (
                <MenuItem key={s.label} onSelect={() => snooze([item.id], s.until(), s.label)}>
                  {s.label}
                </MenuItem>
              ))}
            </MenuSub>
            <MenuItem icon={CheckCheck} onSelect={() => markReviewed([item.id])}>
              Mark as reviewed
            </MenuItem>
            <MenuItem icon={EyeOff} onSelect={() => dismiss([item.id])}>
              Dismiss from my queue
            </MenuItem>
          </>
        ) : (
          <MenuItem icon={RotateCcw} onSelect={() => restore([item.id])}>
            Put back in my queue
          </MenuItem>
        )}
        <MenuLine />
        <MenuLabel>{canAct ? "Changes GitHub, asks first" : "Reconnect to change anything on GitHub"}</MenuLabel>
        {mutationsFor(item, data.viewer).map((m) => (
          <MenuItem key={m.id} danger={m.ask.danger} disabled={!canAct} onSelect={() => confirming.set(m)}>
            {m.label}
          </MenuItem>
        ))}
      </MenuContent>
    </MenuRoot>
  );
}

/** Repository, author, age and size. Commas would run together, so spacing separates them. */
export function Meta({ item, repo = true }: { item: Item; repo?: boolean }) {
  const { data } = useView();
  const author = authorOf(item);
  const failing = item.kind === "pr" ? item.checks.filter((c) => c.conclusion === "failure").length : 0;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-soft">
      {repo && <span className="font-mono">{item.repo}</span>}
      {item.kind === "alert" && <span>{item.alert.source}</span>}
      {author && author !== data.viewer && <span>{author}</span>}
      <Age at={item.at} />
      {item.kind === "pr" && <Diff add={item.pr.additions} del={item.pr.deletions} />}
      {failing > 0 && !item.status.label.endsWith("failing") && (
        <span className="inline-flex items-center gap-1.5 text-red">
          <Dot tone="red" className="size-1.5" />
          {failing} failing
        </span>
      )}
    </span>
  );
}

function Title({ item, className }: { item: Item; className?: string }) {
  const number = numberOf(item);
  return (
    <button
      type="button"
      data-row
      onClick={() => openItem(item.id)}
      className={cn(
        "text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-orange",
        className,
      )}
    >
      {item.title}
      {number !== undefined && <span className="ml-2 font-mono text-[0.86em] text-faint">#{number}</span>}
    </button>
  );
}

/** For the briefing and full pages: a face or icon, two lines, a status. */
export function StoryRow({ item, reason, lead }: { item: Item; reason?: boolean; lead?: ReactNode }) {
  const { marks } = useView();
  const author = authorOf(item);
  const Icon = KIND_ICON[item.kind];
  return (
    <li className={cn("row-hover flex items-start gap-3 border-b py-3 @lg:items-center")}>
      {lead}
      {author ? (
        <Avatar login={author} />
      ) : (
        <span data-tone={item.status.tone} className="flex size-8 shrink-0 items-center justify-center rounded-full border tone-badge">
          <Icon aria-hidden className="size-4" strokeWidth={1.75} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-x-4 gap-y-1.5 @lg:flex-row @lg:items-center">
        <div className="min-w-0 flex-1">
          <Title item={item} className="text-[15px] leading-snug font-medium" />
          <div className="mt-0.5 flex flex-wrap gap-x-3">
            <Meta item={item} />
          </div>
          {reason && item.reason !== item.status.label && (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-soft">
              {marks[item.id]?.pinned && <Pin aria-label="Pinned" className="size-3 text-orange" />}
              {item.reason}
            </p>
          )}
        </div>
        <Badge tone={item.status.tone} className="self-start @lg:self-center">
          {item.status.label}
        </Badge>
      </div>
      <ItemMenu item={item} />
    </li>
  );
}

/** For panels: one line, with the detail that panel is about. */
export function PanelRow({ item, detail, badge = true }: { item: Item; detail?: boolean; badge?: boolean }) {
  const { marks } = useView();
  return (
    <li className={cn("row-hover flex min-h-9 items-center gap-2.5 border-b py-1.5 last:border-b-0")}>
      {marks[item.id]?.pinned ? <Pin aria-label="Pinned" className="size-3 shrink-0 text-orange" /> : <Dot tone={item.status.tone} />}
      <div className="min-w-0 flex-1" title={item.reason}>
        <Title item={item} className={cn("block max-w-full text-sm", detail ? "line-clamp-2" : "truncate")} />
        {detail && <Meta item={item} />}
      </div>
      {badge && <Badge tone={item.status.tone}>{item.status.label}</Badge>}
      <ItemMenu item={item} />
    </li>
  );
}
