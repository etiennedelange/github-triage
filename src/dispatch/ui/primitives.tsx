import { cn } from "cn";
import { Bot, ChevronRight, type LucideIcon } from "lucide-react";
import { DropdownMenu as Menu } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

import { relativeAge } from "@/lib/triage";

import { isBot } from "../domain/triage";
import type { Tone } from "../domain/types";
import { sync, syncing, useView } from "../state";

export function Badge({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      data-tone={tone}
      className={cn(
        "inline-flex h-[22px] items-center rounded-full border tone-badge px-2.5 text-xs font-medium whitespace-nowrap",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const Dot = ({ tone, className }: { tone: Tone; className?: string }) => (
  <span aria-hidden data-tone={tone} className={cn("inline-block size-2 shrink-0 rounded-full bg-tone", className)} />
);

const BUTTONS = {
  solid: "bg-ink text-canvas hover:bg-white",
  outline: "border border-rule-strong text-ink hover:border-soft hover:bg-raised",
  ghost: "text-soft hover:bg-raised hover:text-ink",
  danger: "bg-red text-canvas hover:brightness-110",
};
export function Button({ look = "outline", className, ...props }: ComponentProps<"button"> & { look?: keyof typeof BUTTONS }) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md px-3.5 text-sm font-medium whitespace-nowrap transition-colors disabled:opacity-45 pointer-coarse:h-11",
        BUTTONS[look],
        className,
      )}
      {...props}
    />
  );
}

/** An icon with a name for screen readers and a hover title. */
export function IconButton({ icon: Icon, label, className, ...props }: ComponentProps<"button"> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-soft transition-colors hover:bg-raised hover:text-ink data-[state=open]:bg-raised data-[state=open]:text-ink pointer-coarse:size-11",
        className,
      )}
      {...props}
    >
      <Icon aria-hidden className="size-[17px]" strokeWidth={1.75} />
    </button>
  );
}

export const TextLink = ({ className, ...props }: ComponentProps<"a">) => (
  // eslint-disable-next-line jsx-a11y/anchor-has-content -- the caller's children
  <a
    className={cn("text-soft underline decoration-rule-strong underline-offset-4 hover:text-ink hover:decoration-orange", className)}
    {...props}
  />
);

export function Avatar({ login, className }: { login: string; className?: string }) {
  const initials = login
    .split("-")
    .map((part) => part[0])
    .join("")
    .slice(0, 2);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-rule-strong bg-raised font-serif text-sm text-ink capitalize",
        className,
      )}
    >
      {isBot(login) ? <Bot className="size-4 text-soft" strokeWidth={1.75} /> : initials.length > 1 ? initials : login.slice(0, 2)}
    </span>
  );
}

export function Age({ at, suffix }: { at: string; suffix?: boolean }) {
  const { now } = useView();
  const age = relativeAge(at, now);
  return (
    <time
      dateTime={at}
      title={new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
      className="font-mono text-xs whitespace-nowrap"
    >
      {age}
      {suffix && " ago"}
    </time>
  );
}

export const Diff = ({ add, del }: { add: number; del: number }) => (
  <span className="font-mono text-xs whitespace-nowrap">
    <span className="text-green">+{add}</span> <span className="text-red">−{del}</span>
  </span>
);

export const Skeleton = ({ rows = 4 }: { rows?: number }) => (
  <div role="status" aria-label="Loading" className="flex flex-col gap-3 py-3">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex animate-pulse items-center gap-3">
        <span className="size-2 rounded-full bg-raised" />
        <span className="h-3.5 rounded bg-raised" style={{ width: `${72 - ((i * 17) % 40)}%` }} />
      </div>
    ))}
  </div>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="py-6 text-sm">
    <p className="text-ink">{title}</p>
    {children && <div className="mt-1 text-soft">{children}</div>}
  </div>
);

/** Shown where alerts would be when GitHub didn't let us look. Never an all-clear. */
export function AlertsUnchecked() {
  const busy = syncing.useValue();
  return (
    <Empty title="Security alerts couldn’t be checked">
      <p>The token doesn’t have permission to read them, so there may be some. Grant it access to alerts, then sync again.</p>
      <Button className="mt-3" onClick={() => void sync()} disabled={busy}>
        {busy ? "Checking" : "Check again"}
      </Button>
    </Empty>
  );
}

// --- Menus ---

export const MenuRoot = Menu.Root;
export const MenuTrigger = Menu.Trigger;
const PANEL =
  "z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-52 overflow-y-auto rounded-lg border border-rule-strong bg-surface p-1 shadow-xl shadow-black/40 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0";
const ROW =
  "flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm outline-none select-none data-disabled:opacity-45 data-highlighted:bg-raised pointer-coarse:min-h-11";

export const MenuContent = ({ className, ...props }: ComponentProps<typeof Menu.Content>) => (
  <Menu.Portal>
    <Menu.Content align="end" sideOffset={4} collisionPadding={8} className={cn(PANEL, className)} {...props} />
  </Menu.Portal>
);
export function MenuItem({
  icon: Icon,
  danger,
  children,
  className,
  ...props
}: ComponentProps<typeof Menu.Item> & { icon?: LucideIcon; danger?: boolean }) {
  return (
    <Menu.Item className={cn(ROW, danger && "text-red", className)} {...props}>
      {Icon && <Icon aria-hidden className={cn("size-4 shrink-0", !danger && "text-soft")} strokeWidth={1.75} />}
      {children}
    </Menu.Item>
  );
}
export const MenuCheck = ({ children, ...props }: ComponentProps<typeof Menu.CheckboxItem>) => (
  <Menu.CheckboxItem className={ROW} onSelect={(e) => e.preventDefault()} {...props}>
    <span className="flex size-4 items-center justify-center rounded-sm border border-rule-strong">
      <Menu.ItemIndicator className="size-2 rounded-[2px] bg-orange" />
    </span>
    {children}
  </Menu.CheckboxItem>
);
export const MenuRadioGroup = Menu.RadioGroup;
export const MenuRadio = ({ children, ...props }: ComponentProps<typeof Menu.RadioItem>) => (
  <Menu.RadioItem className={ROW} {...props}>
    <span className="flex size-4 items-center justify-center rounded-full border border-rule-strong">
      <Menu.ItemIndicator className="size-2 rounded-full bg-orange" />
    </span>
    {children}
  </Menu.RadioItem>
);
export const MenuLabel = (props: ComponentProps<typeof Menu.Label>) => (
  <Menu.Label className="px-2.5 pt-2 pb-1 text-xs text-faint" {...props} />
);
export const MenuLine = () => <Menu.Separator className="-mx-1 my-1 h-px bg-rule" />;
export const MenuSub = ({ icon: Icon, label, children }: { icon?: LucideIcon; label: string; children: ReactNode }) => (
  <Menu.Sub>
    <Menu.SubTrigger className={cn(ROW, "data-[state=open]:bg-raised")}>
      {Icon && <Icon aria-hidden className="size-4 shrink-0 text-soft" strokeWidth={1.75} />}
      {label}
      <ChevronRight aria-hidden className="ml-auto size-4 text-faint" />
    </Menu.SubTrigger>
    <Menu.Portal>
      <Menu.SubContent sideOffset={2} collisionPadding={8} className={PANEL}>
        {children}
      </Menu.SubContent>
    </Menu.Portal>
  </Menu.Sub>
);
