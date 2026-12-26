import { Check, ChevronDown, Ellipsis } from "lucide-react";
import type { ReactNode } from "react";

import { activeWorkspace, PANEL_KINDS, PANELS, removeWorkspace, resetWorkspace, starterFor, togglePanel } from "../domain/workspaces";
import { workspaces } from "../state";
import { toast } from "@/client/toasts";
import { PanelGrid } from "./panels";
import { Button, IconButton, MenuCheck, MenuContent, MenuItem, MenuLabel, MenuLine, MenuRoot, MenuTrigger } from "./primitives";
import { copyWorkspace, newWorkspace, renameActive } from "./workspace-dialog";

/** Switches workspace. Toggle buttons rather than tabs: the whole grid below changes. */
export function WorkspaceTabs({ children }: { children?: ReactNode }) {
  const { all, active } = workspaces.useValue();
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b">
      <div role="group" aria-label="Workspace" className="-mb-px flex min-w-0 overflow-x-auto">
        {all.map((w) => (
          <button
            key={w.id}
            type="button"
            aria-pressed={w.id === active}
            onClick={() => workspaces.set((s) => ({ ...s, active: w.id }))}
            className="h-11 shrink-0 border-b-2 border-transparent px-3.5 text-soft first:pl-1 hover:text-ink aria-pressed:border-orange aria-pressed:text-ink"
          >
            {w.name}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

function withUndo(text: string, change: Parameters<typeof workspaces.set>[0]) {
  const before = workspaces.get();
  workspaces.set(change);
  toast({ tone: "ok", text, undo: () => workspaces.set(before) });
}

export function WorkbenchPage() {
  const all = workspaces.useValue();
  const current = activeWorkspace(all);
  const starter = starterFor(current.id);
  const changed = starter && JSON.stringify(starter.panels) !== JSON.stringify(current.panels);
  return (
    <div className="px-4 pt-3 pb-12 sm:px-7">
      <WorkspaceTabs>
        <div className="flex items-center gap-2 pb-1.5">
          <span className="mr-2 hidden items-center gap-1.5 text-xs text-soft sm:flex">
            <Check aria-hidden className="size-3.5 text-green" /> Changes save in this browser
          </span>
          <MenuRoot>
            <MenuTrigger asChild>
              <Button className="h-8">
                Panels <ChevronDown aria-hidden className="size-3.5" />
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuLabel>Show in {current.name}</MenuLabel>
              {PANEL_KINDS.map((kind) => (
                <MenuCheck
                  key={kind}
                  checked={current.panels.some((p) => p.kind === kind)}
                  onCheckedChange={() => workspaces.set((s) => togglePanel(s, kind))}
                >
                  {PANELS[kind]}
                </MenuCheck>
              ))}
            </MenuContent>
          </MenuRoot>
          <MenuRoot>
            <MenuTrigger asChild>
              <IconButton icon={Ellipsis} label="Workspace options" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={newWorkspace}>New workspace</MenuItem>
              <MenuItem onSelect={renameActive}>Rename</MenuItem>
              <MenuItem onSelect={copyWorkspace}>Duplicate</MenuItem>
              {starter && (
                <MenuItem
                  disabled={!changed}
                  onSelect={() => withUndo(`${current.name} is back to its default layout`, (s) => resetWorkspace(s, current.id))}
                >
                  Reset to default layout
                </MenuItem>
              )}
              <MenuLine />
              <MenuItem
                danger
                disabled={all.all.length < 2}
                onSelect={() => withUndo(`${current.name} deleted`, (s) => removeWorkspace(s, current.id))}
              >
                Delete workspace
              </MenuItem>
            </MenuContent>
          </MenuRoot>
        </div>
      </WorkspaceTabs>
      <PanelGrid />
    </div>
  );
}
