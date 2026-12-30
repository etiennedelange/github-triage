// GitHub Actions runs: a button in the header with how many are under way, and the same rows in the rail.

import {
  ChevronDown,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleSlash,
  CircleX,
  Contrast,
  ExternalLink,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useId, type ReactNode } from "react";

import { useWorkflows } from "@/client/api";
import { useNow } from "@/client/now";
import { createStore } from "@/client/store";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ago, relativeAge } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/workbench";
import { isActive, shownRuns, type WorkflowRun, type WorkflowState } from "@/lib/workflows";

import { loaded } from "./loaded";

/** Only what needs you, or went wrong, is coloured. No spinner: only the health tree moves all the time. */
const STATE: Record<WorkflowState, { icon: LucideIcon; tone: Tone; words: string; hint?: string }> = {
  waiting: { icon: CirclePause, tone: "amber", words: "Needs approval", hint: "Held until someone approves it, or its wait timer ends" },
  running: { icon: Contrast, tone: "slate", words: "Running" },
  queued: { icon: CircleDashed, tone: "slate", words: "Queued" },
  failed: { icon: CircleX, tone: "crimson", words: "Failed" },
  passed: { icon: CircleCheck, tone: "slate", words: "Passed" },
  cancelled: { icon: CircleSlash, tone: "slate", words: "Cancelled" },
  skipped: { icon: CircleSlash, tone: "slate", words: "Skipped" },
};

/** What's under way and what just finished, or why that isn't known. */
export function useShownRuns() {
  const report = loaded(useWorkflows());
  const now = useNow();
  return { report, now, ...shownRuns(report.state === "ok" ? report.data.runs : [], now) };
}

type Section = "rail" | "running" | "finished";
/** Which of the lists you folded; remembered. */
const folded = createStore<Section[]>([], {
  key: "triage-workflows-folded",
  parse: (raw) => (Array.isArray(raw) ? (raw as Section[]) : []),
});

/** Runs under a heading that folds them away. Folded, it still says how many there are, and the worst of them: the rail has no room for more. */
export function RunSection({ id, title, runs, children }: { id: Section; title: string; runs: WorkflowRun[]; children: ReactNode }) {
  const open = !folded.useValue().includes(id);
  const listId = useId();
  const count = (state: WorkflowState) => runs.filter((r) => r.state === state).length;
  const [failed, waiting] = [count("failed"), count("waiting")];
  return (
    <section>
      <h2 className="pb-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => folded.set((now) => (open ? [...now, id] : now.filter((s) => s !== id)))}
          className="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[15px] font-semibold hover:bg-muted/60"
        >
          {title}
          <ChevronDown aria-hidden className={cn("size-4 text-muted-foreground", !open && "-rotate-90")} />
          {!open && runs.length > 0 && (
            <span className="ml-auto flex gap-2 text-[13px] whitespace-nowrap font-normal text-muted-foreground tabular-nums">
              {failed > 0 && <span className="font-medium text-crimson">{failed} failed</span>}
              {!failed && waiting > 0 && <span className="font-medium text-amber">{waiting} held</span>}
              {runs.length}
            </span>
          )}
        </button>
      </h2>
      {open && <div id={listId}>{children}</div>}
    </section>
  );
}

/** A run, which opens on GitHub. `narrow`: in the rail, where there's no room for its branch, nor to say the usual. */
export function RunRow({ run, now, narrow }: { run: WorkflowRun; now: number; narrow?: boolean }) {
  const { icon: Icon, tone, words, hint } = STATE[run.state];
  const age = relativeAge(run.startedAt, now);
  return (
    <a
      href={run.url}
      target="_blank"
      rel="noreferrer"
      data-tone={tone}
      title={[hint, `${run.repo}, ${run.subject}`, "Opens on GitHub"].filter(Boolean).join(". ")}
      className={cn("group flex gap-2.5 rounded-md px-2.5 hover:bg-muted/60 [a+&]:mt-0.5", narrow ? "py-1" : "py-1.5")}
    >
      <Icon
        aria-hidden
        className={cn(
          "mt-[3px] size-4 shrink-0",
          run.state === "running" ? "text-foreground [&_path]:fill-current" : tone === "slate" ? "text-muted-foreground" : "text-tone",
        )}
      />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn("min-w-0 flex-1 truncate text-[15px]", narrow && "text-fg-body")}>{run.name}</span>
          {!narrow && (
            <ExternalLink aria-hidden className="size-3.5 shrink-0 self-center text-muted-foreground opacity-0 group-hover:opacity-100" />
          )}
          <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">
            {!isActive(run) ? ago(run.updatedAt, now) : age === "0m" ? "<1m" : age}
          </span>
        </span>
        <span className="flex gap-2.5 text-[13px] text-muted-foreground">
          <span className={cn("shrink-0", tone !== "slate" && "font-medium text-tone", narrow && run.state === "running" && "sr-only")}>
            {words}
          </span>
          {/* The name alone: the title has its owner, and there's no room for both. */}
          <span translate="no" className={cn("truncate", !narrow && "max-w-[60%] shrink-0")}>
            {run.repo.split("/")[1]}
          </span>
          {!narrow && run.subject && <span className="min-w-0 truncate">{run.subject}</span>}
        </span>
      </span>
    </a>
  );
}

/** Always there, so nothing in the header moves when a run starts; it has a number only while something is under way. */
export function WorkflowsButton() {
  const { report, now, active, finished } = useShownRuns();
  const waiting = active.filter((r) => r.state === "waiting").length;
  const label = [
    "Workflows",
    report.state === "pending" ? "checking" : report.state === "failed" ? "couldn't check" : `${active.length} under way`,
    waiting && `${waiting} ${waiting === 1 ? "needs" : "need"} approval`,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" aria-label={label} title={label} className="min-w-8 gap-1.5 px-2">
          <Workflow />
          {active.length > 0 && (
            <span data-tone="amber" className={cn("tabular-nums", waiting > 0 && "text-tone")}>
              {active.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-label="Workflows"
        className="max-h-[min(40rem,var(--radix-popover-content-available-height))] w-100 space-y-3 overflow-y-auto overscroll-contain p-2"
      >
        <RunSection id="running" title="Running" runs={active}>
          {active.map((run) => (
            <RunRow key={run.id} run={run} now={now} />
          ))}
          {!active.length && report.state !== "failed" && (
            <Note>
              {report.state === "pending"
                ? "Checking your repos…"
                : report.data.stale || report.data.unchecked.length
                  ? "Nothing running that we know of."
                  : "Nothing is running."}
            </Note>
          )}
          {report.state === "failed" && <Note warn>Couldn't check: {report.error.message}</Note>}
          {report.state === "ok" && report.data.stale && (
            <Note warn>GitHub didn't answer just now, so this may be out of date: {report.data.stale.message}</Note>
          )}
          {report.state === "ok" && report.data.unchecked.length > 0 && (
            <Note warn>
              <span title={report.data.unchecked.join(", ")}>
                Couldn't check {report.data.unchecked.length === 1 ? report.data.unchecked[0] : `${report.data.unchecked.length} repos`}.
              </span>{" "}
              The GitHub App or token needs read access to Actions.
            </Note>
          )}
        </RunSection>
        {finished.length > 0 && (
          <RunSection id="finished" title="Just finished" runs={finished}>
            {finished.map((run) => (
              <RunRow key={run.id} run={run} now={now} />
            ))}
          </RunSection>
        )}
      </PopoverContent>
    </Popover>
  );
}

const Note = ({ warn, children }: { warn?: boolean; children: ReactNode }) => (
  <p className={cn("px-2.5 py-1 text-[13px] break-words", warn ? "text-amber" : "text-muted-foreground")}>{children}</p>
);
