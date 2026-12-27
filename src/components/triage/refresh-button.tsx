import { Binary, Check, Diff, GitMerge, Layers, RefreshCw } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { menuContent, menuItem } from "./filter-menus";
import { EFFECTS, setEffect, useEffectChoice, useRefreshFx, type Effect } from "./refresh-fx";

export function RefreshButton() {
  const { pending, run } = useRefreshFx();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={run}
      title="Refetch everything from GitHub (r)"
      aria-label={pending ? "Syncing" : "Sync"}
      className="text-muted-foreground"
    >
      <RefreshCw data-icon="inline-start" className={cn(pending && "animate-spin motion-reduce:animate-none")} />
      {/* Both labels share one grid cell so the button never changes width (no layout shift). */}
      <span className="hidden sm:grid">
        <span aria-hidden className="invisible col-start-1 row-start-1">
          Syncing
        </span>
        <span className="col-start-1 row-start-1">{pending ? "Syncing" : "Sync"}</span>
      </span>
    </Button>
  );
}

const META: Record<Effect, { icon: typeof Layers; label: string }> = {
  cascade: { icon: Layers, label: "Cascade" },
  decrypt: { icon: Binary, label: "Decrypt" },
  graph: { icon: GitMerge, label: "Commit graph" },
  diff: { icon: Diff, label: "Diff" },
};

/** Which refresh animation plays. A preference, not a task, so it lives at the foot of the rail. */
export function FxMenu() {
  const fx = useEffectChoice();
  const { icon: Icon, label } = META[fx];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="inline-flex cursor-pointer items-center gap-1.5 py-1 hover:text-foreground data-open:text-foreground">
        <Icon aria-hidden className="size-3" />
        Refresh animation: {label}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" side="top" sideOffset={4} className={menuContent}>
          <DropdownMenu.RadioGroup value={fx} onValueChange={(v) => setEffect(v as Effect)}>
            {EFFECTS.map((e) => {
              const { icon: ItemIcon, label: name } = META[e];
              return (
                <DropdownMenu.RadioItem key={e} value={e} className={menuItem}>
                  <ItemIcon aria-hidden className="size-3.5 text-muted-foreground" />
                  {name}
                  <DropdownMenu.ItemIndicator className="ml-auto pl-4">
                    <Check aria-hidden className="size-3.5" />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
