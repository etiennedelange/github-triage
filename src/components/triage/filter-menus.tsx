import { Check, ChevronDown } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";

import { setFilters } from "@/client/url";
import { repoLabel } from "@/lib/search";
import { cn } from "@/lib/utils";
import { PRIORITIES, type Facets, type Filters, type Priority } from "@/lib/workbench";

import { useWorkbench } from "./context";

export const menuContent =
  "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-xl data-open:animate-in data-open:fade-in-0";
export const menuItem =
  "flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 outline-none select-none data-highlighted:bg-muted data-disabled:opacity-50";

function FilterMenu({
  label,
  value,
  set,
  options,
  text,
  className,
}: {
  label: string;
  value: string;
  set: (value: string) => void;
  options: { value: string; label: ReactNode; count?: number }[];
  text: ReactNode;
  className?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={label}
        className={cn(
          "inline-flex h-8 min-w-0 cursor-pointer items-center gap-1.5 rounded-md border bg-card px-2.5 text-[13px] font-medium whitespace-nowrap hover:bg-muted data-open:bg-muted",
          className,
        )}
      >
        <span className="truncate">{text}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={4} className={menuContent}>
          <DropdownMenu.RadioGroup value={value} onValueChange={set}>
            {options.map((o) => (
              <DropdownMenu.RadioItem key={o.value} value={o.value} className={menuItem}>
                <span className="grid size-3.5 shrink-0 place-items-center">
                  <DropdownMenu.ItemIndicator>
                    <Check aria-hidden className="size-3.5" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {o.label}
                {o.count !== undefined && <span className="ml-auto pl-4 text-xs text-muted-foreground tabular-nums">{o.count}</span>}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

const ANY = "any";

export function RepoMenu({ repos, filters, facets }: { repos: string[]; filters: Filters; facets: Facets }) {
  const { viewer } = useWorkbench();
  return (
    <FilterMenu
      label={`Repo: ${filters.repo ?? "all"}`}
      value={filters.repo ?? ANY}
      set={(v) => setFilters({ repo: v === ANY ? undefined : v })}
      text={filters.repo ? <span className="font-mono text-xs">{filters.repo.split("/")[1]}</span> : "All repos"}
      className="max-w-44"
      options={[
        { value: ANY, label: "All repos", count: facets.allRepos },
        ...repos.map((r) => ({
          value: r,
          label: <span className="font-mono text-xs">{repoLabel(r, viewer)}</span>,
          count: facets.repos.get(r) ?? 0,
        })),
      ]}
    />
  );
}

const PRIORITY: Record<Priority, string> = { critical: "Critical", high: "High and up", medium: "Medium and up", low: "Low and up" };

export function PriorityMenu({ filters: { priority } }: { filters: Filters }) {
  return (
    <FilterMenu
      label={`Priority: ${priority ? PRIORITY[priority] : "any"}`}
      value={priority ?? ANY}
      set={(v) => setFilters({ priority: v === ANY ? undefined : (v as Priority) })}
      text={priority ? PRIORITY[priority] : "Any priority"}
      // "Low and up" is everything, so "Any" stands for it.
      options={[
        { value: ANY, label: "Any priority" },
        ...PRIORITIES.filter((p) => p !== "low").map((p) => ({ value: p as string, label: PRIORITY[p] })),
      ]}
    />
  );
}
