// How a change looks in the app, played once when you get to it: the same marks and timing (globals.css).

import { useEffect, useRef, useState, type CSSProperties } from "react";

import { RotateCcw } from "lucide-react";

import { Edit, Mark } from "@/components/triage/redline";
import { Button } from "@/components/ui/button";

const wait = (ms: number) => ({ "--wait": `${ms}ms` }) as CSSProperties;

const CHANGES = [
  { title: "Add rate limiting to public endpoints", repo: "acme/api", was: "CI: Pending", now: "CI: Passing", tone: "emerald", at: 500 },
  {
    title: "Checkout: support saved payment methods",
    repo: "acme/storefront",
    was: "Needs review",
    now: "Changes requested",
    tone: "amber",
    at: 1700,
  },
];

export function LiveChanges() {
  const box = useRef<HTMLDivElement>(null);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const seen = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setRun(1);
        seen.disconnect();
      },
      { threshold: 0.7 },
    );
    seen.observe(box.current!);
    return () => seen.disconnect();
  }, []);
  return (
    <div ref={box} className="min-h-58 min-w-0 rounded-lg border bg-card py-4 pr-5 pl-3">
      {run > 0 && (
        <ul key={run} aria-label="Example of live changes">
          <li data-tone="blue" data-news="new" data-phase="play" style={wait(2900)} className="relative py-1 pl-6">
            <Mark kind="new" className="absolute top-1 left-1" />
            <div className="truncate text-[15px] leading-6">Document the webhook retry policy</div>
            <p className="text-[13px] leading-5 text-muted-foreground">
              <span className="mr-3 text-tone">Needs review</span>acme/api
            </p>
          </li>
          {CHANGES.map((c) => (
            <li key={c.title} data-tone={c.tone} data-phase="play" style={wait(c.at)} className="relative mt-3 py-1 pl-6">
              <Mark kind="changed" className="absolute top-1 left-1" />
              <div className="truncate text-[15px] leading-6">{c.title}</div>
              <p className="flex gap-3 overflow-hidden text-[13px] leading-5 whitespace-nowrap text-muted-foreground">
                <span className="shrink-0">
                  <Edit news={{ kind: "changed", phase: "play", delay: c.at } as never} was={c.was}>
                    <span className="text-tone">{c.now}</span>
                  </Edit>
                </span>
                <span className="min-w-0 truncate">{c.repo}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      <Button variant="ghost" size="sm" className="mt-3 ml-3 text-muted-foreground" onClick={() => setRun((n) => n + 1)}>
        <RotateCcw data-icon="inline-start" /> Play again
      </Button>
    </div>
  );
}
