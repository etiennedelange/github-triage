// What you can do about an item. One list serves its row, the inspector, the keyboard and the
// command palette, so an action has the same name and effect everywhere.

import {
  Archive,
  Check,
  ExternalLink,
  FileDiff,
  GitMerge,
  LoaderCircle,
  MessageSquare,
  RotateCw,
  Trash2,
  UserPlus,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { ComponentProps } from "react";

import { act, useBusy } from "@/client/act";
import { mark, unmark } from "@/client/marks";
import { toast } from "@/client/toasts";
import { Button } from "@/components/ui/button";
import type { PrDetail } from "@/lib/github/detail";
import { prNextStep, type SecurityAlert } from "@/lib/triage";
import { cn } from "@/lib/utils";
import type { ItemOf, WorkItem } from "@/lib/workbench";

import type { Workbench } from "./context";
import { openDialog } from "./dialogs-store";

export type ItemAction = {
  id: string;
  label: string;
  icon: LucideIcon;
  /** The way forward: filled. `danger`: it removes something. */
  tone?: "positive" | "danger";
  /** Its keyboard shortcut. */
  shortcut?: "a" | "m" | "d";
  /** What stays beside the way forward when the rest fold under "More". */
  beside?: boolean;
  /** Never the row's one action. */
  inspectorOnly?: boolean;
  hint?: string;
} & ({ href: string; run?: never } | { run: () => void; href?: never });

/** `detail`: known once the pull request is open in the inspector. */
export function itemActions(item: WorkItem, { viewer, jump }: Workbench, detail?: PrDetail): ItemAction[] {
  switch (item.kind) {
    case "pr":
      return prActions(item, detail);
    case "issue":
      return issueActions(item, viewer);
    case "alert":
      return alertActions(item, viewer, jump);
    case "branch":
      return item.branch.reason === "idle"
        ? [
            {
              id: "archive",
              label: "Archive",
              icon: Archive,
              hint: "Keep its last commit as a tag, then delete the branch",
              run: () => openDialog({ type: "archive", item }),
            },
            {
              id: "delete",
              label: "Delete branch",
              icon: Trash2,
              tone: "danger",
              shortcut: "d",
              inspectorOnly: true,
              run: () => openDialog({ type: "delete", item }),
            },
          ]
        : [
            {
              id: "delete",
              label: "Delete branch",
              icon: Trash2,
              tone: "danger",
              shortcut: "d",
              run: () => openDialog({ type: "delete", item }),
            },
          ];
    case "event":
      return [{ id: "profile", label: "View profile", icon: ExternalLink, href: item.url }];
  }
}

function prActions(item: ItemOf<"pr">, detail?: PrDetail): ItemAction[] {
  const { pr, mine, home } = item;
  const diff: ItemAction = { id: "diff", label: "Open diff", icon: FileDiff, href: `${pr.url}/files` };
  const comment: ItemAction = { id: "comment", label: "Comment", icon: MessageSquare, run: () => openDialog({ type: "comment", item }) };
  const merge: ItemAction = {
    id: "merge",
    label: "Merge",
    icon: GitMerge,
    tone: "positive",
    shortcut: "m",
    run: () => openDialog({ type: "merge", item }),
  };
  if (home === "merge") return [merge, { ...diff, inspectorOnly: true }, { ...comment, inspectorOnly: true }];
  if (mine) {
    const step = prNextStep(pr);
    const next: ItemAction[] =
      step === "fix-checks"
        ? [
            {
              id: "rerun",
              label: "Re-run",
              icon: RotateCw,
              hint: "Rerun the failed GitHub Actions jobs",
              run: () =>
                void act(item, { type: "rerun", repo: pr.repo, number: pr.number }, `Rerunning the failed checks on #${pr.number}.`),
            },
            { id: "checks", label: "Open checks", icon: ExternalLink, inspectorOnly: true, href: `${pr.url}/checks` },
          ]
        : step === "resolve-conflicts"
          ? [{ id: "resolve", label: "Resolve", icon: Wrench, href: `${pr.url}/conflicts` }]
          : step === "address-review"
            ? [{ id: "address", label: "Address", icon: FileDiff, href: `${pr.url}/files` }]
            : [];
    return [
      ...next,
      ...(step === "address-review" ? [] : [{ ...diff, inspectorOnly: next.length > 0 }]),
      { ...comment, inspectorOnly: true },
    ];
  }
  if (pr.isDraft) return [diff, { ...comment, inspectorOnly: true }];
  // Offered once it's known that you can, and that nothing but your review is in the way.
  const mergeable = detail?.canMerge && detail.methods.length > 0 && !pr.conflicting && (pr.checks === "passing" || pr.checks === "none");
  const review = home === "review";
  return [
    ...(mergeable
      ? [
          {
            id: "approve-merge",
            label: "Approve & merge",
            icon: GitMerge,
            tone: "positive",
            inspectorOnly: true,
            run: () => openDialog({ type: "approve-merge", item }),
          } satisfies ItemAction,
        ]
      : []),
    {
      id: "approve",
      label: "Approve",
      icon: Check,
      tone: mergeable ? undefined : "positive",
      inspectorOnly: !review,
      run: () => openDialog({ type: "approve", item }),
    },
    {
      id: "request-changes",
      label: "Request changes",
      icon: Wrench,
      inspectorOnly: true,
      run: () => openDialog({ type: "request-changes", item }),
    },
    { ...comment, inspectorOnly: !review },
    { ...diff, beside: true },
  ];
}

function issueActions(item: ItemOf<"issue">, viewer: string): ItemAction[] {
  const { issue, home } = item;
  const isMine = issue.assignees.some((a) => a.toLowerCase() === viewer.toLowerCase());
  const out: ItemAction[] = [];
  if (!isMine)
    out.push({
      id: "assign-me",
      label: "Assign me",
      icon: UserPlus,
      tone: "positive",
      shortcut: "a",
      run: () => void act(item, { type: "assign", repo: issue.repo, number: issue.number }, `#${issue.number} is assigned to you.`),
    });
  out.push({
    id: "assign",
    label: isMine ? "Add assignee" : "Assign",
    icon: UserPlus,
    inspectorOnly: isMine,
    run: () => openDialog({ type: "assign", item }),
  });
  if (home === "intake" && !item.mark)
    out.push({
      id: "triaged",
      label: "Triaged",
      icon: Check,
      hint: "Hide it until something new happens on it. Kept in this browser.",
      run: () => {
        mark(item.id, { kind: "triaged", at: issue.updatedAt });
        toast({ tone: "ok", text: `#${issue.number} is hidden until something new happens on it.`, undo: () => unmark(item.id) });
      },
    });
  out.push({ id: "comment", label: "Comment", icon: MessageSquare, inspectorOnly: true, run: () => openDialog({ type: "comment", item }) });
  return out;
}

/** Where to revoke common keys. Anything else: GitHub's alert says how. */
const PROVIDERS: [RegExp, string][] = [
  [/stripe/i, "https://dashboard.stripe.com/apikeys"],
  [/github/i, "https://github.com/settings/tokens"],
  [/openai/i, "https://platform.openai.com/api-keys"],
  [/anthropic/i, "https://console.anthropic.com/settings/keys"],
  [/\baws\b|amazon/i, "https://console.aws.amazon.com/iam/home#/security_credentials"],
];
export const revokeUrl = (alert: SecurityAlert) => PROVIDERS.find(([name]) => name.test(alert.title))?.[1];

function alertActions({ alert, fix, url, ...rest }: ItemOf<"alert">, viewer: string, jump: Workbench["jump"]): ItemAction[] {
  const item = { ...rest, alert, fix, url } as ItemOf<"alert">;
  const dismiss: ItemAction = {
    id: "dismiss",
    label: alert.source === "secret-scanning" ? "Close alert" : "Dismiss alert",
    icon: Archive,
    inspectorOnly: true,
    run: () => openDialog({ type: "dismiss", item }),
  };
  const onGitHub: ItemAction = { id: "alert", label: "Open on GitHub", icon: ExternalLink, inspectorOnly: true, href: url };
  const [owner] = alert.repo.split("/");
  if (alert.source === "secret-scanning")
    return [
      {
        id: "revoke",
        label: "Revoke key",
        icon: ExternalLink,
        hint: "Opens the provider, or GitHub's alert",
        href: revokeUrl(alert) ?? url,
      },
      {
        id: "audit",
        label: "Audit log",
        icon: ExternalLink,
        href:
          owner.toLowerCase() === viewer.toLowerCase()
            ? "https://github.com/settings/security-log"
            : `https://github.com/organizations/${owner}/settings/audit-log?q=${encodeURIComponent(`repo:${alert.repo}`)}`,
      },
      onGitHub,
      { ...dismiss, beside: true },
    ];
  // Without a fix PR, GitHub's alert is where to see if there's a fix, and to create the update.
  if (fix)
    return [
      { id: "fix", label: "View fix PR", icon: Wrench, hint: `#${fix.number} ${fix.title}`, run: () => jump(fix.url) },
      onGitHub,
      dismiss,
    ];
  return [{ ...onGitHub, inspectorOnly: false }, dismiss];
}

/** A button set as text, for a list where outlined ones would be the loudest thing on the page. */
export const plainAction =
  "px-0 text-muted-foreground hover:text-foreground has-data-[icon=inline-end]:pr-0 has-data-[icon=inline-start]:pl-0";

/** An action as a button, or a link if it's done elsewhere. */
export function ActionButton({
  action,
  item,
  filled,
  plain,
  size = "xs",
  className,
}: {
  action: ItemAction;
  item: WorkItem;
  filled?: boolean;
  plain?: boolean;
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
}) {
  const busy = useBusy().has(item.id);
  const Icon = busy && action.run ? LoaderCircle : action.icon;
  const props = {
    size,
    title: action.hint,
    variant: filled ? ("default" as const) : plain ? ("link" as const) : ("outline" as const),
    className: cn(plain && plainAction, action.tone === "danger" && "text-destructive hover:text-destructive", className),
  };
  // Names the item: a list of rows would otherwise hold many "Approve" buttons.
  const label = `${action.label}: ${item.title}`;
  if (action.href !== undefined)
    return (
      <Button {...props} asChild>
        <a href={action.href} target="_blank" rel="noreferrer" aria-label={`${label} (opens a new tab)`}>
          {action.label}
          <ExternalLink data-icon="inline-end" className="opacity-80" />
        </a>
      </Button>
    );
  return (
    <Button {...props} disabled={busy} onClick={action.run} aria-label={label}>
      {(filled || busy) && <Icon data-icon="inline-start" className={cn(busy && "animate-spin motion-reduce:animate-none")} />}
      {action.label}
    </Button>
  );
}
