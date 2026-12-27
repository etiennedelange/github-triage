import { AppLink } from "@/client/url";

import { Kbd } from "./chips";
import { useShortcutsOn } from "./shortcuts";
import { HealthTree } from "./tree";

const HINTS: [keys: string[], what: string][] = [
  [["j", "k"], "Back to the list"],
  [["/"], "Search, or run a command"],
  [["?"], "All shortcuts"],
];

/** Where Esc ends up, with everything closed: your health tree, and the ways back in. */
export function NothingOpen({ health, waiting }: { health?: number; waiting: number }) {
  const keys = useShortcutsOn();
  return (
    <div className="flex min-h-full flex-col items-center justify-center px-6 py-10 text-center">
      {health !== undefined && <HealthTree value={health} className="mb-8 w-72 max-w-full" />}
      <h1 className="text-xl font-semibold tracking-[-0.01em]">Nothing open</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">
        {waiting > 0
          ? `${waiting} ${waiting === 1 ? "item is" : "items are"} waiting in your inbox.`
          : "Open the inbox, a queue or a repo to start."}
      </p>
      <AppLink href="/" className="mt-5 inline-flex h-8 items-center rounded-md border bg-card px-3 text-sm font-medium hover:bg-muted">
        Open the inbox
      </AppLink>
      {keys && (
        <dl className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-[13px] text-muted-foreground max-sm:hidden">
          {HINTS.map(([on, what]) => (
            <div key={what} className="flex items-center gap-2">
              <dt className="flex gap-1">
                {on.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
