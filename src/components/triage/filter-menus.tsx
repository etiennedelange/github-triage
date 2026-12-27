import { Check, ListFilter } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { setFilters } from "@/client/url";
import { cn } from "@/lib/utils";
import { PRIORITIES, type Filters, type Priority } from "@/lib/workbench";

export const menuContent =
  "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-xl data-open:animate-in data-open:fade-in-0";
export const menuItem =
  "flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 outline-none select-none data-highlighted:bg-muted data-disabled:opacity-50";

const ANY = "any";

export const PRIORITY: Record<Priority, string> = { critical: "Critical", high: "High and up", medium: "Medium and up", low: "Low and up" };

const Tick = () => (
  <span className="grid size-3.5 shrink-0 place-items-center">
    <DropdownMenu.ItemIndicator>
      <Check aria-hidden className="size-3.5" />
    </DropdownMenu.ItemIndicator>
  </span>
);

/** Everything that narrows the list, behind one button. What's on shows beside the title, to clear. */
export function FilterMenu({ filters: { queue, priority, all, hideBots } }: { filters: Filters }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground data-open:bg-muted data-open:text-foreground">
        <ListFilter aria-hidden className="size-4" />
        Filter
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={4} className={cn(menuContent, "min-w-56")}>
          {/* A queue you picked always shows all of itself. */}
          {!queue && (
            <DropdownMenu.CheckboxItem checked={!all} onCheckedChange={(on) => setFilters({ all: !on })} className={menuItem}>
              <Tick />
              Only what needs action
            </DropdownMenu.CheckboxItem>
          )}
          <DropdownMenu.CheckboxItem checked={!!hideBots} onCheckedChange={(on) => setFilters({ hideBots: on })} className={menuItem}>
            <Tick />
            Hide bots
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Separator className="mx-2 my-1 h-px bg-border" />
          <DropdownMenu.RadioGroup
            aria-label="Priority"
            value={priority ?? ANY}
            onValueChange={(v) => setFilters({ priority: v === ANY ? undefined : (v as Priority) })}
          >
            {/* "Low and up" is everything, so "Any" stands for it. */}
            {[ANY, ...PRIORITIES.filter((p) => p !== "low")].map((p) => (
              <DropdownMenu.RadioItem key={p} value={p} className={menuItem}>
                <Tick />
                {p === ANY ? "Any priority" : PRIORITY[p as Priority]}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
