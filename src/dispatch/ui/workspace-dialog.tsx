// Naming a workspace, whether it's new, a copy, or being renamed.

import { Dialog } from "radix-ui";
import { useState } from "react";

import { createStore } from "@/client/store";

import { activeWorkspace, addWorkspace, PANEL_KINDS, PANELS, renameWorkspace, type Panel, type PanelKind } from "../domain/workspaces";
import { go } from "../route";
import { workspaces } from "../state";
import { Button } from "./primitives";

type Ask = { mode: "new" | "copy" | "rename"; name: string };
const asking = createStore<Ask | null>(null);

export const newWorkspace = () => asking.set({ mode: "new", name: "" });
export const copyWorkspace = () => asking.set({ mode: "copy", name: activeWorkspace(workspaces.get()).name });
export const renameActive = () => asking.set({ mode: "rename", name: activeWorkspace(workspaces.get()).name });

const COPY = {
  new: { title: "New workspace", button: "Create workspace" },
  copy: { title: "Duplicate workspace", button: "Duplicate workspace" },
  rename: { title: "Rename workspace", button: "Rename workspace" },
};

function Form({ ask }: { ask: Ask }) {
  const [name, setName] = useState(ask.mode === "copy" ? `${ask.name} copy` : ask.name);
  const [picked, setPicked] = useState<PanelKind[]>(["queue", "activity"]);
  const { title, button } = COPY[ask.mode];
  const save = () => {
    const id = `w${Date.now().toString(36)}`;
    workspaces.set((s) => {
      if (ask.mode === "rename") return renameWorkspace(s, s.active, name);
      const panels = ask.mode === "copy" ? activeWorkspace(s).panels : picked.map((kind): Panel => ({ kind, width: 3 }));
      return addWorkspace(s, id, name, panels);
    });
    asking.set(null);
    go("workbench");
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Dialog.Title className="headline text-2xl">{title}</Dialog.Title>
      <label className="mt-5 block text-[13px] text-soft">
        Name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          required
          className="mt-1.5 block h-10 w-full rounded-md border border-rule-strong bg-canvas px-3 text-base text-ink"
        />
      </label>
      {ask.mode === "new" && (
        <fieldset className="mt-5">
          <legend className="text-[13px] text-soft">Panels to start with</legend>
          <div className="mt-2 grid gap-x-4 sm:grid-cols-2">
            {PANEL_KINDS.map((kind) => (
              <label key={kind} className="flex min-h-8 items-center gap-2.5 pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="size-4 accent-orange"
                  checked={picked.includes(kind)}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, kind] : p.filter((k) => k !== kind)))}
                />
                {PANELS[kind]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Dialog.Close asChild>
          <Button look="ghost">Cancel</Button>
        </Dialog.Close>
        <Button type="submit" look="solid" disabled={!name.trim()}>
          {button}
        </Button>
      </div>
    </form>
  );
}

export function WorkspaceDialog() {
  const ask = asking.useValue();
  return (
    <Dialog.Root open={ask !== null} onOpenChange={(open) => !open && asking.set(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 w-[30rem] max-w-[calc(100vw-2rem)] -translate-1/2 rounded-lg border border-rule-strong bg-surface p-6"
        >
          {ask && <Form ask={ask} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
