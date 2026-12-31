import { TriangleAlert } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type Warning = { key: string; text: ReactNode };

/** One icon in the header for trouble with GitHub that concerns the whole page; what it is shows on hover, focus or tap. */
export function Warnings({ warnings }: { warnings: Warning[] }) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enter = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(leaving.current);
    setOpen(true);
  };
  // Long enough to cross the gap to the box, which can hold a button.
  const leave = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => setOpen(false), 150);
  };
  return (
    <>
      <span role="status" className="sr-only">
        {warnings.length > 0 && "Some of this may be out of date. See the warning in the header."}
      </span>
      {warnings.length > 0 && (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="GitHub warnings"
              className="text-amber hover:text-amber aria-expanded:text-amber"
              onPointerEnter={enter}
              onPointerLeave={leave}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOpen(true)}
              // Hover or focus opened it already, so a press must not close it: it goes on to what's inside.
              onClick={(e) => {
                e.preventDefault();
                setOpen(true);
                content.current?.querySelector("button")?.focus();
              }}
            >
              <TriangleAlert />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            ref={content}
            aria-label="GitHub warnings"
            collisionPadding={12}
            className="space-y-2 text-sm"
            onPointerEnter={enter}
            onPointerLeave={leave}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            {warnings.map(({ key, text }) => (
              <div key={key}>{text}</div>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </>
  );
}
