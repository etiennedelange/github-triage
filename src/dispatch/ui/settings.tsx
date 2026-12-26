import { X } from "lucide-react";
import { Dialog } from "radix-ui";

import { dismissToast, toast, useToasts } from "@/client/toasts";

import { initial } from "../domain/workspaces";
import { marks, SCENARIOS, scenario, scope, seen, setScenario, settingsOpen, workspaces, type Scenario } from "../state";
import { Button, IconButton } from "./primitives";

function clearSaved() {
  marks.set({});
  workspaces.set(initial);
  seen.set([]);
  scope.set([]);
  toast({ tone: "ok", text: "Marks, workspaces and filters cleared from this browser" });
}

export function SettingsDialog() {
  const open = settingsOpen.useValue();
  const now = scenario.useValue();
  return (
    <Dialog.Root open={open} onOpenChange={settingsOpen.set}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[33rem] max-w-[calc(100vw-2rem)] -translate-1/2 overflow-y-auto rounded-lg border border-rule-strong bg-surface p-6"
        >
          <Dialog.Title className="headline text-2xl">Settings</Dialog.Title>
          <Dialog.Close asChild>
            <IconButton icon={X} label="Close" className="absolute top-4 right-4" />
          </Dialog.Close>
          <fieldset className="mt-5">
            <legend className="font-serif text-lg font-semibold">Demo state</legend>
            <p className="mt-1 text-[13px] text-soft">
              See how Dispatch looks when something is missing or wrong. This reloads the demo data.
            </p>
            <div className="mt-2">
              {(Object.keys(SCENARIOS) as Scenario[]).map((id) => (
                <label key={id} className="flex min-h-10 items-center gap-3 border-b pointer-coarse:min-h-11">
                  <input
                    type="radio"
                    name="scenario"
                    className="size-4 accent-orange"
                    checked={now === id}
                    onChange={() => setScenario(id)}
                  />
                  <span className="w-40">{SCENARIOS[id].label}</span>
                  <span className="text-[13px] text-soft">{SCENARIOS[id].hint}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <section className="mt-7">
            <h3 className="font-serif text-lg font-semibold">Saved in this browser</h3>
            <p className="mt-1 text-[13px] text-soft">Your pins, snoozes, dismissed items, workspaces and chosen repositories.</p>
            <Button className="mt-3" onClick={clearSaved}>
              Clear everything saved
            </Button>
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Toasts() {
  const all = useToasts();
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-60 flex flex-col items-center gap-2">
      {all.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex max-w-full animate-in items-center gap-4 rounded-md border border-rule-strong bg-raised py-1.5 pr-1.5 pl-4 shadow-xl shadow-black/40 fade-in-0 slide-in-from-bottom-2"
        >
          <span>{t.text}</span>
          {t.undo && (
            <button
              type="button"
              className="font-medium text-orange underline-offset-4 hover:underline"
              onClick={() => {
                t.undo?.();
                dismissToast(t.id);
              }}
            >
              Undo
            </button>
          )}
          <IconButton icon={X} label="Close message" onClick={() => dismissToast(t.id)} />
        </div>
      ))}
    </div>
  );
}
