// The confirmation before an action that others see or that can't be undone, and the toasts after.

import { CircleCheck, CircleX, ExternalLink, RotateCw, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useLayoutEffect, useRef, useState, type FormEvent, type PointerEvent, type ReactNode } from "react";

import { act, runUpdates } from "@/client/act";
import { useAssignees, usePrDetail, useUpdateVerdicts } from "@/client/api";
import { dismissToast, useToasts } from "@/client/toasts";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { DISMISS_REASONS, type ActionRequest, type MergeMethod } from "@/lib/actions";
import { earlyMinors, planUpdates, type UpdateRule, type UpdateVerdict } from "@/lib/updates";
import { cn } from "@/lib/utils";
import type { ItemOf } from "@/lib/workbench";

import { CiChip, PrStateChip } from "./chips";
import { closeDialog, dialog, type DialogRequest } from "./dialogs-store";

export function ActionDialog() {
  const request = dialog.useValue();
  return (
    <Dialog.Root open={request !== null} onOpenChange={(open) => !open && closeDialog()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 data-open:animate-in data-open:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[min(18vh,8rem)] left-1/2 z-50 max-h-[calc(100dvh-min(18vh,8rem)-1rem)] overflow-y-auto overscroll-contain w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border bg-popover p-5 text-sm shadow-2xl outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95"
        >
          {request && <Body request={request} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Body({ request }: { request: DialogRequest }) {
  switch (request.type) {
    case "approve":
    case "approve-merge":
    case "merge":
      return <ReviewForm type={request.type} item={request.item} />;
    case "request-changes":
    case "comment":
      return <TextForm type={request.type} item={request.item as ItemOf<"pr">} />;
    case "assign":
      return <AssignForm item={request.item} />;
    case "delete":
    case "archive":
      return <BranchForm type={request.type} item={request.item} />;
    case "dismiss":
      return <DismissForm item={request.item} />;
    case "updates":
      return <UpdatesForm items={request.items} />;
  }
}

function Form({
  title,
  subject,
  confirm,
  danger,
  disabled,
  onConfirm,
  focusConfirm,
  children,
}: {
  title: string;
  /** What it's about, as "repo#1" or a name. */
  subject: ReactNode;
  /** Without it there is nothing to do but read. */
  confirm?: string;
  danger?: boolean;
  disabled?: boolean;
  onConfirm?: () => void;
  focusConfirm?: boolean;
  children?: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [focusFirst] = useState(focusConfirm);
  // Not autoFocus: on a short screen that would scroll what it's about out of sight.
  useLayoutEffect(() => {
    if (focusFirst) button.current?.focus({ preventScroll: true });
  }, [focusFirst]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (disabled || !onConfirm) return;
    closeDialog();
    onConfirm();
  };
  return (
    <form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && e.currentTarget.requestSubmit()}
      className="space-y-4"
    >
      <div>
        <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
        <div className="mt-1 break-words text-muted-foreground">{subject}</div>
      </div>
      {children}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={closeDialog}>
          {confirm ? "Cancel" : "Close"}
        </Button>
        {confirm && (
          <>
            {/* Moved here on open, so Enter confirms: you've just asked for it, and Esc backs out. */}
            <Button
              type="submit"
              size="sm"
              variant={danger ? "outline" : "default"}
              disabled={disabled}
              ref={button}
              className={cn(danger && "border-destructive/50 text-destructive hover:text-destructive")}
            >
              {confirm}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}

const field =
  "w-full rounded-md border border-field bg-background px-2.5 py-2 text-sm pointer-coarse:text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40";

const Subject = ({ item }: { item: ItemOf<"pr"> | ItemOf<"issue"> }) => (
  <>
    <span className="font-mono text-xs">
      {item.repo}#{item.kind === "pr" ? item.pr.number : item.issue.number}
    </span>{" "}
    {item.title}
  </>
);

const METHOD: Record<MergeMethod, string> = { merge: "Create a merge commit", squash: "Squash and merge", rebase: "Rebase and merge" };

/** Approve, merge or both, of exactly the commit you were shown. */
function ReviewForm({ type, item }: { type: "approve" | "approve-merge" | "merge"; item: ItemOf<"pr"> }) {
  const { pr } = item;
  const query = usePrDetail(pr, true);
  const detail = query.data?.ok ? query.data.data : undefined;
  const [picked, setPicked] = useState<MergeMethod>();
  const method = picked ?? detail?.methods[0];
  const merging = type !== "approve";
  const subject = { repo: pr.repo, number: pr.number };

  const confirm = async () => {
    if (!detail) return;
    if (type !== "merge" && !(await act(item, { type: "approve", ...subject, sha: detail.sha }, `Approved #${pr.number}.`))) return;
    if (merging && method) await act(item, { type: "merge", ...subject, sha: detail.sha, method }, `Merged #${pr.number}.`);
  };
  const problem =
    query.isError || (query.data && !query.data.ok) ? "Couldn't read this pull request from GitHub, so it can't be done from here." : null;
  return (
    <Form
      key={detail ? "ready" : "loading"}
      title={{ approve: "Approve this pull request?", "approve-merge": "Approve and merge?", merge: "Merge this pull request?" }[type]}
      subject={<Subject item={item} />}
      confirm={{ approve: "Approve", "approve-merge": "Approve & merge", merge: "Merge" }[type]}
      disabled={!detail || (merging && !method)}
      focusConfirm={!!detail}
      onConfirm={() => void confirm()}
    >
      <div className="flex flex-wrap gap-1.5">
        <PrStateChip pr={pr} mine={item.mine} />
        <CiChip state={pr.checks} />
      </div>
      {problem ? (
        <p role="alert" className="text-destructive">
          {problem}{" "}
          <a href={pr.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
            Open it on GitHub
          </a>
        </p>
      ) : !detail ? (
        <Skeleton className="h-9" />
      ) : (
        <>
          <p className="text-muted-foreground">
            {merging ? (
              <>
                Merges <code className="font-mono text-xs text-foreground">{detail.head}</code> into{" "}
                <code className="font-mono text-xs text-foreground">{detail.base}</code>, up to commit{" "}
                <code className="font-mono text-xs text-foreground">{detail.sha.slice(0, 7)}</code>.
              </>
            ) : (
              <>
                Your approval is for commit <code className="font-mono text-xs text-foreground">{detail.sha.slice(0, 7)}</code>, and
                everyone on the pull request sees it.
              </>
            )}
          </p>
          {merging && detail.methods.length > 0 && (
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">How to merge</span>
              <select value={method} onChange={(e) => setPicked(e.target.value as MergeMethod)} className={field}>
                {detail.methods.map((m) => (
                  <option key={m} value={m}>
                    {METHOD[m]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {merging && !detail.canMerge && <p className="text-amber">GitHub says you can't push to {pr.repo}, so it may refuse this.</p>}
        </>
      )}
    </Form>
  );
}

function TextForm({ type, item }: { type: "request-changes" | "comment"; item: ItemOf<"pr"> | ItemOf<"issue"> }) {
  const [body, setBody] = useState("");
  const number = item.kind === "pr" ? item.pr.number : item.issue.number;
  const asking = type === "request-changes";
  return (
    <Form
      title={asking ? "Request changes" : "Comment"}
      subject={<Subject item={item} />}
      confirm={asking ? "Request changes" : "Comment"}
      disabled={!body.trim()}
      onConfirm={() =>
        void act(
          item,
          { type, repo: item.repo, number, body: body.trim() },
          asking ? `Requested changes on #${number}.` : `Commented on #${number}.`,
        )
      }
    >
      <textarea
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        rows={5}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        aria-label={asking ? "What needs to change" : "Your comment"}
        placeholder={asking ? "What needs to change?" : "Markdown works"}
        className={cn(field, "resize-y")}
      />
    </Form>
  );
}

function AssignForm({ item }: { item: ItemOf<"issue"> }) {
  const [login, setLogin] = useState("");
  const people = useAssignees(item.repo);
  const { number } = item.issue;
  const name = login.trim().replace(/^@/, "");
  return (
    <Form
      title="Assign to someone"
      subject={<Subject item={item} />}
      confirm="Assign"
      disabled={!name}
      onConfirm={() => void act(item, { type: "assign", repo: item.repo, number, login: name }, `#${number} is assigned to ${name}.`)}
    >
      <input
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        list="assignees"
        value={login}
        onChange={(e) => setLogin(e.target.value)}
        aria-label="GitHub username"
        placeholder="GitHub username"
        autoComplete="off"
        spellCheck={false}
        className={field}
      />
      <datalist id="assignees">
        {people.data?.ok &&
          people.data.data.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
      </datalist>
    </Form>
  );
}

function BranchForm({ type, item }: { type: "delete" | "archive"; item: ItemOf<"branch"> }) {
  const { branch } = item;
  const archive = type === "archive";
  return (
    <Form
      title={archive ? "Archive this branch?" : "Delete this branch?"}
      subject={
        <span className="font-mono text-xs">
          {branch.repo} / {branch.name}
        </span>
      }
      confirm={archive ? "Archive" : "Delete branch"}
      danger={!archive}
      focusConfirm
      onConfirm={() =>
        void act(
          item,
          { type: archive ? "archive-branch" : "delete-branch", repo: branch.repo, branch: branch.name, committedAt: branch.committedAt },
          archive ? `Archived ${branch.name} as the tag archive/${branch.name}.` : `Deleted ${branch.name}.`,
        )
      }
    >
      <p className="text-muted-foreground">
        {archive ? (
          <>
            Its last commit is kept as the tag <code className="font-mono text-xs text-foreground">archive/{branch.name}</code>, then the
            branch is deleted.
          </>
        ) : branch.pr ? (
          `Pull request #${branch.pr.number} was ${branch.reason}. You can restore the branch from there.`
        ) : (
          "It never had a pull request, so its commits are lost with it. Archive it to keep them."
        )}{" "}
        If someone has pushed to it since, nothing happens.
      </p>
    </Form>
  );
}

function DismissForm({ item }: { item: ItemOf<"alert"> }) {
  const { alert } = item;
  const reasons = Object.entries(DISMISS_REASONS[alert.source]);
  const [reason, setReason] = useState(reasons[0][0]);
  const secret = alert.source === "secret-scanning";
  return (
    <Form
      title={secret ? "Close this alert?" : "Dismiss this alert?"}
      subject={
        <>
          <span className="font-mono text-xs">{alert.repo}</span> {alert.title}
        </>
      }
      confirm={secret ? "Close alert" : "Dismiss alert"}
      onConfirm={() =>
        void act(
          item,
          { type: "dismiss-alert", repo: alert.repo, number: alert.number, url: alert.url, source: alert.source, reason } as ActionRequest,
          `${secret ? "Closed" : "Dismissed"}: ${alert.title}.`,
        )
      }
    >
      <label className="block space-y-1">
        <span className="text-xs text-muted-foreground">Why</span>
        <select value={reason} onChange={(e) => setReason(e.target.value)} className={field}>
          {reasons.map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </label>
      {secret && <p className="text-muted-foreground">This doesn't revoke the key. Do that with its provider first.</p>}
    </Form>
  );
}

const PLACES = 3;
const brief = ({ updates }: UpdateVerdict) =>
  updates
    .slice(0, PLACES)
    .map((u) => `${u.name} ${u.version}`)
    .join(", ") + (updates.length > PLACES ? ` and ${updates.length - PLACES} more` : "");

const RULE = {
  pass: { tone: "emerald", Icon: CircleCheck, words: "Passed" },
  refresh: { tone: "amber", Icon: RotateCw, words: "Has to run again" },
  held: { tone: "crimson", Icon: CircleX, words: "Stopped here" },
} as const;

/** The answer for one update. Pointing at it shows the rules it came from; so does a tap or Enter. */
function Checklist({ answer, reason, state, rules }: { answer: string; reason?: string; state: UpdateRule["state"]; rules: UpdateRule[] }) {
  const [open, setOpen] = useState(false);
  const hovering = useRef(false);
  const leftByMouse = useRef(false);
  const hover = (on: boolean) => (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    hovering.current = on;
    leftByMouse.current = true;
    setOpen(on);
  };
  // A list that comes and goes with the mouse leaves the focus where it was.
  const keepFocus = (e: Event) => hovering.current && e.preventDefault();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        onPointerEnter={hover(true)}
        onPointerLeave={hover(false)}
        // The mouse has already opened it, so its click mustn't close it.
        onClick={(e) => {
          if (hovering.current) e.preventDefault();
          else leftByMouse.current = false;
        }}
        className="mt-1 block max-w-full cursor-help rounded-sm py-0.5 text-left text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 pointer-coarse:py-2"
      >
        <span data-tone={RULE[state].tone} className="font-medium text-tone underline decoration-dotted underline-offset-4">
          {answer}
        </span>
        {reason && ` · ${reason}`}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={`${answer}: the rules`}
        onOpenAutoFocus={keepFocus}
        onCloseAutoFocus={(e) => leftByMouse.current && e.preventDefault()}
        className="w-auto max-w-[min(22rem,calc(100vw-1.5rem))] p-3.5 text-[13px]"
      >
        <ol>
          {rules.map((rule, i) => {
            const { tone, Icon, words } = RULE[rule.state];
            return (
              <li key={rule.text} className="relative flex gap-2.5 pb-2 last:pb-0">
                {i < rules.length - 1 && <span aria-hidden className="absolute top-5 bottom-0 left-[7.5px] w-px bg-border" />}
                <Icon aria-hidden data-tone={tone} className="mt-0.5 size-4 shrink-0 text-tone" />
                <span className={cn("min-w-0 break-words", rule.state === "pass" ? "text-muted-foreground" : "text-foreground")}>
                  <span className="sr-only">{words}: </span>
                  {rule.text}
                </span>
              </li>
            );
          })}
        </ol>
      </PopoverContent>
    </Popover>
  );
}

const FIRST: UpdateRule = { state: "refresh", text: "Another update in this repo goes first." };

/** Merges every Dependabot update that's safe, after showing what that comes to. */
function UpdatesForm({ items: given }: { items: ItemOf<"pr">[] }) {
  // As they were when you asked: the list behind changes while this is open.
  const [items] = useState(given);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const query = useUpdateVerdicts(items.map((i) => i.pr));
  const read = items.flatMap((item) => {
    const answer = query.data?.get(item.pr.url);
    return answer ? [{ item, repo: item.repo, answer }] : [];
  });
  const fit = read.flatMap(({ item, repo, answer }) =>
    answer.ok && answer.data.state !== "held" ? [{ item, repo, verdict: answer.data }] : [],
  );
  const held = read.flatMap(({ item, answer }) =>
    !answer.ok
      ? [{ item, reason: `Couldn't be checked: ${answer.error.message}`, rules: [] }]
      : answer.data.state === "held"
        ? [{ item, reason: answer.data.reason, rules: answer.data.rules }]
        : [],
  );
  // Merging then happens on GitHub, or by itself where a repo has auto-merge.
  const readOnly = fit.some((f) => f.verdict.readOnly);
  const plan = planUpdates(fit.filter((f) => !off.has(f.item.id)));
  const steps = new Map(plan.map((p) => [p.item.id, p.step]));
  const merges = plan.filter((p) => p.step === "merge").length;
  const refreshes = plan.length - merges;
  const toggle = (id: string) => setOff((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));

  return (
    <Form
      key={query.data ? "ready" : "loading"}
      title={readOnly ? "Safe updates" : "Merge safe updates?"}
      subject={
        readOnly
          ? "Dependabot's minor and patch updates whose checks all passed. This app can only read your repos, so merge them on GitHub."
          : "Dependabot's minor and patch updates whose checks all passed. Each is checked once more before it's merged."
      }
      confirm={
        readOnly
          ? undefined
          : merges
            ? `Merge ${merges}${refreshes ? `, re-check ${refreshes}` : ""}`
            : refreshes
              ? `Re-check ${refreshes}`
              : "Merge"
      }
      disabled={plan.length === 0}
      focusConfirm={plan.length > 0}
      onConfirm={() => void runUpdates(plan.map(({ item, verdict, step }) => ({ item, step, sha: verdict.sha })))}
    >
      {!query.data ? (
        <div aria-busy aria-label="Checking each update" className="space-y-2">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      ) : (
        <div className="-mx-2 max-h-[45vh] space-y-4 overflow-y-auto px-2">
          {fit.length === 0 && <p className="text-muted-foreground">None of them can be merged without a look.</p>}
          {fit.length > 0 && (
            <ul className="space-y-3">
              {fit.map(({ item, verdict }) => {
                const early = earlyMinors(verdict.updates);
                const waits = verdict.state === "refresh" || steps.get(item.id) === "refresh";
                const rules = waits && verdict.state === "safe" ? [...verdict.rules, FIRST] : verdict.rules;
                return (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-start gap-2.5">
                      {!readOnly && (
                        <input
                          type="checkbox"
                          checked={!off.has(item.id)}
                          onChange={() => toggle(item.id)}
                          className="mt-1 size-4 shrink-0 accent-primary"
                        />
                      )}
                      <span className="min-w-0 break-words">
                        {readOnly ? (
                          <a href={item.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                            <Subject item={item} />
                          </a>
                        ) : (
                          <Subject item={item} />
                        )}
                        <span className="block text-[13px] text-muted-foreground">{brief(verdict)}</span>
                        {early.length > 0 && (
                          <span className="block text-[13px] text-amber">
                            Below 1.0, so a minor version may break things: {early.join(", ")}.
                          </span>
                        )}
                      </span>
                    </label>
                    <div className={cn(!readOnly && "pl-6.5")}>
                      {waits ? (
                        <Checklist answer="Update first" state="refresh" reason={verdict.reason ?? FIRST.text} rules={rules} />
                      ) : (
                        <Checklist answer="Safe" state="pass" reason={`passed all ${rules.length} rules`} rules={rules} />
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {held.length > 0 && (
            <div className="space-y-2 border-t pt-3">
              <h3 className="text-[13px] text-muted-foreground">Left for you</h3>
              <ul className="space-y-2">
                {held.map(({ item, reason, rules }) => (
                  <li key={item.id} className="break-words">
                    <a href={item.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
                      <Subject item={item} />
                    </a>
                    {rules.length ? (
                      <Checklist answer="Not safe" state="held" reason={reason} rules={rules} />
                    ) : (
                      <span className="block text-[13px] text-muted-foreground">{reason}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {query.data && (
        <p className="text-[13px] text-muted-foreground">Repos where updates merge themselves use a shorter list of their own.</p>
      )}
      {!readOnly && merges > 0 && <p className="text-muted-foreground">Repos that deploy from their main branch will deploy.</p>}
    </Form>
  );
}

export function Toasts() {
  const toasts = useToasts();
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-4 z-60 flex flex-col items-center gap-2">
      {toasts.map((t) => {
        const Icon = t.tone === "ok" ? CircleCheck : CircleX;
        return (
          <div
            key={t.id}
            role={t.tone === "ok" ? "status" : "alert"}
            data-tone={t.tone === "ok" ? "emerald" : "crimson"}
            className="pointer-events-auto flex max-w-[36rem] items-start gap-2.5 rounded-lg border tone-edge bg-popover py-2.5 pr-2 pl-3 text-sm shadow-2xl animate-in fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none"
          >
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-tone" />
            <p className="min-w-0 break-words">
              {t.text}
              {t.href && (
                <a
                  href={t.href}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-2 inline-flex items-center gap-1 whitespace-nowrap underline underline-offset-4"
                >
                  Open on GitHub <ExternalLink aria-hidden className="size-3" />
                </a>
              )}
            </p>
            {t.undo && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  t.undo?.();
                  dismissToast(t.id);
                }}
              >
                Undo
              </Button>
            )}
            <Button variant="ghost" size="icon-xs" aria-label="Close" onClick={() => dismissToast(t.id)}>
              <X />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
