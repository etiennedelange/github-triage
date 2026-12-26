import { Binary, Layers, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { setEffect, useEffectChoice, useRefreshFx, type Effect } from "./refresh-fx";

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

const META: Record<Effect, { icon: typeof Layers; label: string; next: Effect }> = {
  cascade: { icon: Layers, label: "Cascade", next: "decrypt" },
  decrypt: { icon: Binary, label: "Decrypt", next: "cascade" },
};

/** Which refresh animation plays. A preference, not a task, so it lives at the foot of the rail. */
export function FxToggle() {
  const fx = useEffectChoice();
  const { icon: Icon, label, next } = META[fx];
  return (
    <button
      type="button"
      onClick={() => setEffect(next)}
      aria-label={`Refresh animation: ${label}. Switch to ${META[next].label}`}
      className="inline-flex items-center gap-1.5 py-1 hover:text-foreground"
    >
      <Icon aria-hidden className="size-3" />
      Refresh animation: {label}
    </button>
  );
}
