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
import { useId, useState, type ReactNode } from "react";

import { useWorkflowJobs, useWorkflows } from "@/client/api";
import { useNow } from "@/client/now";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ago, relativeAge } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/workbench";
import {
  duration,
  isActive,
  jobName,
  progressOf,
  runsWithJobs,
  shownRuns,
  stepName,
  type Progress,
  type WorkflowJob,
  type WorkflowRun,
  type WorkflowState,
  type WorkflowStep,
} from "@/lib/workflows";

import { FoldButton, folded, setOpen, Unfold } from "./fold";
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

/** Runs under a heading that folds them away. Folded, it still says how many there are, and the worst of them: the rail has no room for more. */
export function RunSection({
  id,
  title,
  runs,
  children,
}: {
  id: "rail" | "running" | "finished";
  title: string;
  runs: WorkflowRun[];
  children: ReactNode;
}) {
  const open = !folded.useValue().includes(id);
  const listId = useId();
  const count = (state: WorkflowState) => runs.filter((r) => r.state === state).length;
  const [failed, waiting] = [count("failed"), count("waiting")];
  return (
    <section>
      <h2 className="pb-1">
        <FoldButton
          open={open}
          controls={listId}
          onClick={() => setOpen(id, !open)}
          className="h-8 px-2.5 text-[15px] font-semibold"
          summary={
            runs.length > 0 && (
              <>
                {failed > 0 && <span className="font-medium text-crimson">{failed} failed</span>}
                {!failed && waiting > 0 && <span className="font-medium text-amber">{waiting} held</span>}
                {runs.length}
              </>
            )
          }
        >
          {title}
        </FoldButton>
      </h2>
      <Unfold open={open} id={listId}>
        {children}
      </Unfold>
    </section>
  );
}

function StateIcon({ state, className }: { state: WorkflowState; className?: string }) {
  const { icon: Icon, tone } = STATE[state];
  return (
    <Icon
      aria-hidden
      data-tone={tone}
      className={cn(
        "shrink-0",
        state === "running" ? "text-foreground [&_path]:fill-current" : tone === "slate" ? "text-muted-foreground" : "text-tone",
        className,
      )}
    />
  );
}

/** Mounted only while its section is open, so that nobody asks GitHub for steps you don't see. */
export function RunRows({ runs, now, narrow }: { runs: WorkflowRun[]; now: number; narrow?: boolean }) {
  const all = loaded(useWorkflows());
  // For every list the same runs, so that the rail and the popover share one request.
  const read = loaded(useWorkflowJobs(runsWithJobs(all.state === "ok" ? all.data.runs : [], now)));
  const report = read.state === "ok" ? read.data : undefined;
  return runs.map((run) => (
    <RunRow
      key={run.id}
      run={run}
      now={now}
      narrow={narrow}
      jobs={report?.runs.find((r) => r.id === run.id)?.jobs ?? []}
      readAt={report ? Date.parse(report.fetchedAt) : now}
    />
  ));
}

/**
 * A run, which opens on GitHub, and under it the step it's on, which unfolds all its jobs.
 * `narrow`: in the rail, where there's no room for its branch.
 */
function RunRow({
  run,
  now,
  narrow,
  jobs,
  readAt,
}: {
  run: WorkflowRun;
  now: number;
  narrow?: boolean;
  jobs: WorkflowJob[];
  readAt: number;
}) {
  const [open, setOpen] = useState(false);
  const jobsId = useId();
  const { tone, words, hint } = STATE[run.state];
  const age = relativeAge(run.startedAt, now);
  const progress = progressOf(run, jobs);
  return (
    <div className="group rounded-md hover:bg-muted/60 [div+&]:mt-1.5">
      <a
        href={run.url}
        target="_blank"
        rel="noreferrer"
        data-tone={tone}
        title={[hint, `${run.repo}, ${run.subject}`, "Opens on GitHub"].filter(Boolean).join(". ")}
        className={cn("flex gap-2.5 rounded-md px-2.5", narrow ? "py-1.5" : "py-2", progress && "pb-0")}
      >
        <StateIcon state={run.state} className="mt-[3px] size-4" />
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
          <span className="mt-0.5 flex gap-2.5 text-[13px] text-muted-foreground">
            <span className={cn("shrink-0", tone !== "slate" && "font-medium text-tone", run.state === "running" && "sr-only")}>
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
      {progress && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? jobsId : undefined}
          onClick={() => setOpen(!open)}
          title={describe(progress)}
          className={cn(
            "flex w-full cursor-pointer items-center gap-1.5 rounded-md pr-2.5 pl-9 text-left text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:min-h-8",
            narrow ? "pt-1 pb-1.5" : "pt-1 pb-2",
          )}
        >
          <span translate="no" className="flex min-w-0 flex-1 gap-1.5">
            {/* The step is what you came for, so the job's name gives way first. Open, the list below says it. */}
            <span className={cn("truncate", !open && progress.step && "max-w-[40%] shrink-0")}>
              {open && jobs.length > 1 ? `${jobs.length} jobs` : jobName(progress.job.name)}
            </span>
            {!open && progress.step && (
              <>
                <span aria-hidden>›</span>
                <span className="min-w-0 truncate text-foreground">{stepName(progress.step.name)}</span>
              </>
            )}
          </span>
          {!open && !narrow && progress.others > 0 && (
            <span className="shrink-0">
              +{progress.others} {progress.others === 1 ? "job" : "jobs"}
            </span>
          )}
          {progress.at && (!open || jobs.length === 1) && (
            <span className="shrink-0 tabular-nums">
              {progress.at.step}/{progress.at.of}
            </span>
          )}
          <ChevronDown
            aria-hidden
            className={cn("size-3.5 shrink-0 transition-transform duration-180 motion-reduce:transition-none", !open && "-rotate-90")}
          />
        </button>
      )}
      {progress && (
        <Unfold open={open} id={jobsId}>
          <div className="pt-0.5 pr-2.5 pb-3 pl-9 text-[13px]">
            {/* One job is named on the line above, and the run opens it on GitHub. */}
            {jobs.length === 1 && jobs[0].steps.length > 0 ? (
              <Steps of={jobs[0]} readAt={readAt} />
            ) : (
              <ul aria-label={`Jobs of ${run.name}`} className="space-y-1.5">
                {jobs.map((job) => (
                  <li key={job.id}>
                    <Line of={job} name={jobName(job.name)} readAt={readAt} href={job.url} />
                    {job.steps.length > 0 && (
                      <div className="ml-[7px] border-l pl-3">
                        <Steps of={job} readAt={readAt} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Unfold>
      )}
    </div>
  );
}

const Steps = ({ of, readAt }: { of: WorkflowJob; readAt: number }) => (
  <ol aria-label={`Steps of ${jobName(of.name)}`}>
    {of.steps.map((step, i) => (
      <li key={i}>
        <Line of={step} name={stepName(step.name)} readAt={readAt} />
      </li>
    ))}
  </ol>
);

const describe = ({ job, step, at, others }: Progress) =>
  [
    `${STATE[job.state].words}: ${jobName(job.name)}`,
    step && at && `Step ${at.step} of ${at.of}: ${stepName(step.name)}`,
    others > 0 && `${others} more ${others === 1 ? "job" : "jobs"} like it`,
  ]
    .filter(Boolean)
    .join(". ");

/** A job or a step, with GitHub's own name for it on hover: how it stands and how long it took, or has taken when GitHub was asked. */
function Line({ of, name, readAt, href }: { of: WorkflowStep; name: string; readAt: number; href?: string }) {
  const now = of.state === "running" || of.state === "failed";
  const look = cn("min-w-0 flex-1 truncate", now ? "text-foreground" : "text-muted-foreground", of.state === "running" && "font-medium");
  return (
    <span className="flex items-center gap-2 leading-7">
      <StateIcon state={of.state} className="size-3.5" />
      <span className="sr-only">{STATE[of.state].words}: </span>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          translate="no"
          title={`${of.name}. Opens on GitHub`}
          className={cn(look, "hover:underline")}
        >
          {name}
        </a>
      ) : (
        <span translate="no" title={of.name} className={look}>
          {name}
        </span>
      )}
      <span className="shrink-0 text-muted-foreground tabular-nums">{duration(of, readAt)}</span>
    </span>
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
        className="max-h-[min(40rem,var(--radix-popover-content-available-height))] w-105 max-w-[calc(100vw-1.5rem)] space-y-4 overflow-y-auto overscroll-contain p-2"
      >
        <RunSection id="running" title="Running" runs={active}>
          <RunRows runs={active} now={now} />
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
            <RunRows runs={finished} now={now} />
          </RunSection>
        )}
      </PopoverContent>
    </Popover>
  );
}

const Note = ({ warn, children }: { warn?: boolean; children: ReactNode }) => (
  <p className={cn("px-2.5 py-1 text-[13px] break-words", warn ? "text-amber" : "text-muted-foreground")}>{children}</p>
);
