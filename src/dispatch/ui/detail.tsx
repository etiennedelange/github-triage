// The sheet that shows one item, repository or branch, and the dialog that confirms changes.

import { X } from "lucide-react";
import { AlertDialog, Dialog } from "radix-ui";
import { useState, type ReactNode } from "react";

import { repoHealth } from "../domain/triage";
import type { Item } from "../domain/types";
import { confirming, deleteBranch, detail, mutationsFor, openDetail, runMutation, useView, type Detail, type Mutation } from "../state";
import { BranchRow, CheckRow, PulseBars } from "./panels";
import { Age, Badge, Button, Diff, Empty, IconButton } from "./primitives";
import { ItemMenu, KIND_LABEL, numberOf, PanelRow } from "./rows";

const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl className="mt-5 border-t text-sm">
    {rows.map(([name, value]) => (
      <div key={name} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b py-2">
        <dt className="text-soft">{name}</dt>
        <dd className="break-words">{value}</dd>
      </div>
    ))}
  </dl>
);
const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono text-[13px]">{children}</span>;
const RepoLink = ({ repo }: { repo: string }) => (
  <button
    type="button"
    className="font-mono text-[13px] underline decoration-rule-strong underline-offset-4 hover:decoration-orange"
    onClick={() => openDetail({ type: "repo", id: repo })}
  >
    {repo}
  </button>
);
const Sub = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-7">
    <h3 className="border-b border-rule-strong pb-1.5 font-serif text-lg font-semibold">{title}</h3>
    {children}
  </section>
);
const REVIEW = { approved: "Approved", changes_requested: "Changes requested", review_required: "Waiting for a review" };

function ItemBody({ item }: { item: Item }) {
  if (item.kind === "alert") {
    const { alert } = item;
    return (
      <>
        <p className="mt-4 text-[15px]">{alert.detail}</p>
        <div data-tone={item.status.tone} className="mt-4 rounded-md border tone-badge px-4 py-3">
          <p className="text-[13px]">What to do</p>
          <p className="text-[15px] text-ink">{alert.fix}</p>
        </div>
        <Facts
          rows={[
            ["Repository", <RepoLink key="r" repo={item.repo} />],
            ["Where", alert.where],
            ["Found by", alert.source],
            ["Opened", <Age key="a" at={alert.createdAt} suffix />],
          ]}
        />
      </>
    );
  }
  if (item.kind === "issue") {
    const { issue } = item;
    return (
      <>
        <p className="mt-4 text-[15px]">{issue.body}</p>
        <Facts
          rows={[
            ["Repository", <RepoLink key="r" repo={item.repo} />],
            ["Opened by", issue.author],
            ["Assigned to", issue.assignees.join(", ") || "Nobody"],
            ["Labels", issue.labels.join(", ") || "None"],
            ["Updated", <Age key="a" at={issue.updatedAt} suffix />],
          ]}
        />
      </>
    );
  }
  const { pr } = item;
  return (
    <>
      <p className="mt-4 text-[15px]">{pr.body}</p>
      <Facts
        rows={[
          ["Repository", <RepoLink key="r" repo={item.repo} />],
          ["Author", pr.author],
          ["Branch", <Mono key="b">{`${pr.head} into ${pr.base}`}</Mono>],
          [
            "Size",
            <span key="s" className="flex flex-wrap gap-x-3">
              <Diff add={pr.additions} del={pr.deletions} /> {pr.changedFiles} files
            </span>,
          ],
          ["Review", REVIEW[pr.reviewDecision]],
          ["Reviewers asked", pr.reviewers.join(", ") || "Nobody"],
          ["Merge", pr.mergeable ? "No conflicts" : `Conflicts with ${pr.base}`],
          ["Labels", pr.labels.join(", ") || "None"],
          ["Updated", <Age key="a" at={pr.updatedAt} suffix />],
        ]}
      />
      <Sub title="Checks">
        {item.checks.length ? (
          <ul>
            {item.checks
              .toSorted((a, b) => Number(b.conclusion === "failure") - Number(a.conclusion === "failure"))
              .map((c) => (
                <CheckRow key={c.id} run={c} />
              ))}
          </ul>
        ) : (
          <Empty title="No checks ran on this pull request" />
        )}
      </Sub>
    </>
  );
}

function ItemDetail({ item }: { item: Item }) {
  const { data, canAct } = useView();
  const number = numberOf(item);
  const actions = mutationsFor(item, data.viewer).filter((m) => !m.ask.danger);
  return (
    <>
      <p className="text-[13px] text-soft">
        {KIND_LABEL[item.kind]}
        {number !== undefined && <span className="ml-2 font-mono">#{number}</span>}
      </p>
      <Dialog.Title className="mt-1.5 headline text-[27px] leading-tight">{item.title}</Dialog.Title>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Badge tone={item.status.tone}>{item.status.label}</Badge>
        {item.reason !== item.status.label && <span className="text-[13px] text-soft">{item.reason}</span>}
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        {actions.map((m, i) => (
          <Button key={m.id} look={i === 0 ? "solid" : "outline"} disabled={!canAct} onClick={() => confirming.set(m)}>
            {m.label}
          </Button>
        ))}
        <ItemMenu item={item}>
          <Button>More</Button>
        </ItemMenu>
      </div>
      <ItemBody item={item} />
      <p className="mt-6 text-xs text-faint">Demo item, so there’s no page on GitHub to open.</p>
    </>
  );
}

function RepoDetail({ id }: { id: string }) {
  const { data, items } = useView();
  const repo = data.repos.find((r) => r.id === id);
  if (!repo) return <Gone what="This repository isn’t in your selection" />;
  const health = repoHealth(id, data, items);
  const own = items.filter((i) => i.repo === id);
  const branches = data.branches.filter((b) => b.repo === id);
  const runs = data.checks.filter((c) => c.repo === id && c.pr === undefined);
  return (
    <>
      <p className="text-[13px] text-soft">Repository</p>
      <Dialog.Title className="mt-1.5 headline text-[27px]">{id}</Dialog.Title>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Badge tone={health.tone}>{health.label}</Badge>
        <span className="text-[13px] text-soft">{health.why}</span>
      </div>
      <Facts
        rows={[
          ["Visibility", repo.visibility === "private" ? "Private" : "Public"],
          ["Default branch", <Mono key="b">{repo.defaultBranch}</Mono>],
          ["Last activity", <Age key="a" at={repo.lastActivityAt} suffix />],
          [
            "Last 14 days",
            <span key="c" className="flex items-center gap-3">
              <PulseBars repo={repo} /> {repo.commits.reduce((a, b) => a + b, 0)} commits
            </span>,
          ],
        ]}
      />
      <Sub title="Open items">
        {own.length ? (
          <ul>
            {own.map((i) => (
              <PanelRow key={i.id} item={i} />
            ))}
          </ul>
        ) : (
          <Empty title="Nothing is open here" />
        )}
      </Sub>
      {runs.length > 0 && (
        <Sub title="Default branch">
          <ul>
            {runs.map((c) => (
              <CheckRow key={c.id} run={c} />
            ))}
          </ul>
        </Sub>
      )}
      {branches.length > 0 && (
        <Sub title="Stale branches">
          <ul>
            {branches.map((b) => (
              <BranchRow key={b.name} branch={b} />
            ))}
          </ul>
        </Sub>
      )}
    </>
  );
}

function BranchDetail({ id }: { id: string }) {
  const { data, canAct } = useView();
  const branch = data.branches.find((b) => `${b.repo}:${b.name}` === id);
  if (!branch) return <Gone what="This branch is gone" />;
  return (
    <>
      <p className="text-[13px] text-soft">Branch</p>
      <Dialog.Title className="mt-1.5 headline text-[27px] break-words">{branch.name}</Dialog.Title>
      <Button className="mt-5" disabled={!canAct} onClick={() => confirming.set(deleteBranch(branch.repo, branch.name))}>
        Delete branch
      </Button>
      <Facts
        rows={[
          ["Repository", <RepoLink key="r" repo={branch.repo} />],
          ["Why it’s here", branch.why],
          ["Last commit", <Age key="a" at={branch.lastCommitAt} suffix />],
          ["By", branch.author],
          ["Compared to main", `${branch.aheadBy} ahead, ${branch.behindBy} behind`],
        ]}
      />
    </>
  );
}

const Gone = ({ what }: { what: string }) => (
  <>
    <Dialog.Title className="headline text-[27px]">{what}</Dialog.Title>
    <p className="mt-3 text-soft">It was merged, closed or removed, or it’s outside the repositories you’ve chosen.</p>
  </>
);

function Body({ target }: { target: Detail }) {
  const { items } = useView();
  if (target.type === "repo") return <RepoDetail id={target.id} />;
  if (target.type === "branch") return <BranchDetail id={target.id} />;
  const item = items.find((i) => i.id === target.id);
  return item ? <ItemDetail item={item} /> : <Gone what="This item is no longer open" />;
}

export function DetailSheet() {
  const target = detail.useValue();
  return (
    <Dialog.Root open={target !== null} onOpenChange={(open) => !open && detail.set(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/55 data-open:animate-in data-open:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="@container fixed inset-y-0 right-0 z-40 w-[34rem] max-w-full overflow-y-auto border-l border-rule-strong bg-canvas px-5 py-6 duration-200 outline-none data-open:animate-in data-open:slide-in-from-right-12 data-open:fade-in-0 sm:px-7"
        >
          <Dialog.Close asChild>
            <IconButton icon={X} label="Close" className="absolute top-4 right-4 z-10" />
          </Dialog.Close>
          {target && <Body target={target} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ConfirmBody({ m }: { m: Mutation }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <AlertDialog.Title className="headline text-2xl">{m.ask.title}</AlertDialog.Title>
      <AlertDialog.Description className="mt-3 text-[15px] text-soft">{m.ask.body}</AlertDialog.Description>
      <p className="mt-3 text-[13px] text-orange">This is the demo, so only the demo data changes.</p>
      <div className="mt-6 flex justify-end gap-2">
        <AlertDialog.Cancel asChild>
          <Button look="ghost" disabled={busy}>
            Cancel
          </Button>
        </AlertDialog.Cancel>
        <Button
          look={m.ask.danger ? "danger" : "solid"}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await runMutation(m);
            confirming.set(null);
          }}
        >
          {busy ? "Working" : m.ask.confirm}
        </Button>
      </div>
    </>
  );
}

export function ConfirmDialog() {
  const m = confirming.useValue();
  return (
    <AlertDialog.Root open={m !== null} onOpenChange={(open) => !open && confirming.set(null)}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[29rem] max-w-[calc(100vw-2rem)] -translate-1/2 rounded-lg border border-rule-strong bg-surface p-6">
          {m && <ConfirmBody m={m} />}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
