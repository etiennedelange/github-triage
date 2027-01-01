import { useEffect, useState } from "react";

import { HealthTree, useMood } from "@/components/triage/tree";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { SIGN_IN_REASONS, type SignInReason } from "@/lib/signin";

import { Brand, GitHubMark, mount } from "./page";

const NOTES: Record<SignInReason, { title: string; text: string; wrong?: boolean }> = {
  expired: {
    title: "That sign-in link has expired",
    text: "It was too old, or was opened in another browser. Sign in again from here.",
    wrong: true,
  },
  failed: { title: "GitHub didn't finish signing you in", text: "It's often temporary. Try again in a moment.", wrong: true },
  cancelled: { title: "Sign-in cancelled", text: "Nothing was shared. Sign in whenever you're ready." },
  denied: {
    title: "This account doesn't have access yet",
    text: "You signed in to GitHub, but that account isn't on this site's list. Use one that is, or run your own copy.",
    wrong: true,
  },
  "signed-out": { title: "You're signed out", text: "Your GitHub tokens were deleted from the server." },
  ended: { title: "Your session ended", text: "Sign in again to get back to your inbox." },
};

const FACTS = [
  ["It reads", "your pull requests, issues, checks, branches and security alerts."],
  ["It changes nothing", "on GitHub unless you press a button for it."],
  ["Your GitHub token", "stays on the server, and is deleted when you sign out."],
];

/** The tree buds as you arrive: from nearly bare to full. */
function useGrowing() {
  const [value, setValue] = useState(48);
  useEffect(() => {
    const timer = setTimeout(() => setValue(97), 350);
    return () => clearTimeout(timer);
  }, []);
  return value;
}

function SignIn() {
  const given = new URLSearchParams(location.search).get("reason");
  const reason = SIGN_IN_REASONS.find((r) => r === given);
  useMood(97);
  const note = reason && NOTES[reason];
  const [leaving, setLeaving] = useState(false);
  // Back from GitHub without signing in: the browser may show this page as you left it.
  useEffect(() => {
    const back = () => setLeaving(false);
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(30rem,2fr)_3fr]">
      <div className="flex flex-col bg-card px-6 py-5 sm:px-12 lg:border-r">
        <header className="flex items-center justify-between">
          <Brand />
          <ThemeToggle />
        </header>
        <main className="mx-auto flex w-full max-w-100 flex-1 flex-col justify-center py-12">
          {note && (
            <div
              role={note.wrong ? "alert" : "status"}
              data-tone={note.wrong ? "amber" : "slate"}
              className="tone-tint mb-8 rounded-lg px-4 py-3 text-sm"
            >
              <p className="font-semibold text-tone">{note.title}</p>
              <p className="mt-0.5 text-fg-body">{note.text}</p>
            </div>
          )}
          <h1 className="text-3xl font-semibold tracking-[-0.02em]">Sign in to your inbox</h1>
          <p className="mt-2.5 text-[17px] text-fg-body">See what's waiting on you across all your repos, most urgent first.</p>
          <Button asChild className="mt-8 h-12 w-full gap-2.5 text-base">
            <a href="/auth/login" onClick={() => setLeaving(true)}>
              <GitHubMark />
              {leaving ? "Opening GitHub…" : "Continue with GitHub"}
            </a>
          </Button>
          <p className="mt-3 text-sm text-muted-foreground">
            Only for accounts on this site's list.{" "}
            <a href="/welcome#run" className="rounded-sm underline underline-offset-4 hover:text-foreground">
              Run your own copy
            </a>{" "}
            instead: it's free.
          </p>
          <ul className="mt-10 space-y-3 border-t pt-6 text-sm text-muted-foreground">
            {FACTS.map(([what, rest]) => (
              <li key={what}>
                <span className="font-medium text-foreground">{what}</span> {rest}
              </li>
            ))}
          </ul>
        </main>
        <footer className="text-sm text-muted-foreground">
          <a href="/welcome" className="rounded-sm underline underline-offset-4 hover:text-foreground">
            What GitHub Triage does
          </a>
        </footer>
      </div>
      <div className="flex items-end justify-center overflow-hidden px-10 pb-[12vh] max-lg:hidden">
        <HealthTree value={useGrowing()} className="w-full max-w-150" />
      </div>
    </div>
  );
}

mount(<SignIn />);
