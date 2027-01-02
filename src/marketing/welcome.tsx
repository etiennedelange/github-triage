import { useEffect, useState, type ReactNode } from "react";

import { Kbd } from "@/components/triage/chips";
import { HealthTree } from "@/components/triage/tree";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Tone } from "@/lib/workbench";

import { LiveChanges } from "./live";
import { Brand, mount, SOURCE } from "./page";
import changesDark from "./shots/changes-dark.webp";
import changesLight from "./shots/changes-light.webp";
import changesPhoneDark from "./shots/changes-phone-dark.webp";
import changesPhoneLight from "./shots/changes-phone-light.webp";
import healthDark from "./shots/health-dark.webp";
import healthLight from "./shots/health-light.webp";
import healthPhoneDark from "./shots/health-phone-dark.webp";
import healthPhoneLight from "./shots/health-phone-light.webp";
import inboxDark from "./shots/inbox-dark.webp";
import inboxLight from "./shots/inbox-light.webp";
import inboxPhoneDark from "./shots/inbox-phone-dark.webp";
import inboxPhoneLight from "./shots/inbox-phone-light.webp";
import { TryIt } from "./try-it";
import { TOKEN_URL } from "../../local/token.mjs";

const SPONSOR = "https://github.com/sponsors/etiennedelange";
const WIDTH = "mx-auto w-full max-w-312 px-5 sm:px-8";

type Size = [width: number, height: number];
type Themed = { dark: string; light: string; size: Size };

/** The theme you're in, and only that one is downloaded: a lazy picture that isn't displayed never is. `phone`: below 40rem. */
function Shot({ dark, light, size, phone, alt, className }: Themed & { phone?: Themed; alt: string; className?: string }) {
  return (
    <div className={className}>
      {(["dark", "light"] as const).map((theme) => (
        <picture key={theme} className={theme === "dark" ? "hidden dark:block" : "dark:hidden"}>
          {phone && <source media="(max-width: 39.99rem)" srcSet={phone[theme]} width={phone.size[0]} height={phone.size[1]} />}
          <img
            src={theme === "dark" ? dark : light}
            alt={alt}
            width={size[0]}
            height={size[1]}
            loading="lazy"
            className="h-auto w-full rounded-lg border"
          />
        </picture>
      ))}
    </div>
  );
}

const RunIt = ({ className }: { className?: string }) => (
  <Button asChild className={cn("h-12 px-5 text-base", className)}>
    <a href="#run">Run it on your computer</a>
  </Button>
);

const Code = ({ children }: { children: ReactNode }) => <code className="font-mono text-[0.92em] text-foreground">{children}</code>;

/** One command, to copy whole. */
function Command({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div className="mt-2.5 flex items-center gap-2 rounded-lg border bg-card py-1.5 pr-1.5 pl-4">
      <pre className="min-w-0 flex-1 overflow-x-auto py-1.5 font-mono text-sm" tabIndex={0}>
        {children}
      </pre>
      <Button
        variant="outline"
        aria-label={`Copy: ${children}`}
        onClick={() =>
          void navigator.clipboard.writeText(children).then(
            () => setCopied(true),
            () => {},
          )
        }
      >
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </Button>
    </div>
  );
}

const H2 = ({ id, children }: { id?: string; children: ReactNode }) => (
  <h2 id={id} className="text-3xl leading-[1.12] font-semibold tracking-[-0.025em] sm:text-[2.75rem]">
    {children}
  </h2>
);
const Lead = ({ children }: { children: ReactNode }) => (
  <p className="mt-4 max-w-[58ch] text-lg leading-relaxed text-fg-body">{children}</p>
);

/** In the order the app lists them, which is the point. */
const GROUPS: [tone: Tone, name: string, what: string][] = [
  ["crimson", "Emergencies", "Leaked secrets and critical alerts"],
  ["blue", "Needs your review", "Pull requests where someone asked for you"],
  ["amber", "Your pull requests to fix", "Failing checks, conflicts and requested changes"],
  ["slate", "Unassigned issues", "New on your repos, and nobody has them yet"],
  ["violet", "Leftover branches", "Their pull request is closed, or they've been quiet for two weeks"],
];

const KEYS: [keys: string[], what: string][] = [
  [["j", "k"], "Move through the list"],
  [["o"], "Open it on GitHub"],
  [["a"], "Assign an issue to yourself"],
  [["f"], "Read at full width"],
  [["/"], "Find or run anything"],
];

const TRUST: [title: string, points: string[]][] = [
  [
    "What it reads",
    [
      "Pull requests, issues, checks, branches and workflow runs",
      "Dependabot, code scanning and secret scanning alerts",
      "The diffs you open, and those in a summary you ask for",
    ],
  ],
  [
    "What it changes",
    [
      "Nothing at all with a read-only token, which is what we recommend",
      "With more access, nothing on GitHub until you press a button",
      "It asks before it approves, comments or dismisses an alert",
      "You approve the commit you were shown: if someone pushed since, GitHub refuses",
    ],
  ],
  [
    "Where it all stays",
    [
      "It runs on your computer, and only that computer can open it",
      "Your token is kept in memory, and goes to GitHub and nowhere else",
      "There's no account with us, and nothing of yours reaches us",
      "The source is public, so you can check all of this",
    ],
  ],
];

const QUESTIONS: [question: string, answer: ReactNode][] = [
  [
    "Does it work with private repos and organizations?",
    <>
      Yes. A read-only token covers one owner: you, or one organization. To see both at once, use the GitHub CLI's sign-in and name the
      organization: <Code>pnpm start --gh --orgs acme</Code>
    </>,
  ],
  [
    "How fast does it update?",
    "While it's open, it looks for changes to pull requests and issues every two minutes, and reads everything again every 15. Sync does that at once. A copy you host yourself hears from GitHub within seconds.",
  ],
  [
    "Is my code sent to an AI?",
    "Not by default. What changed has an optional review by Claude, which reads diffs. Until it has been set up, summaries use only GitHub's own data and fixed rules, and nothing goes to an AI.",
  ],
  [
    "Does it replace GitHub?",
    "No. It shows what needs you and handles the quick decisions. For long reviews and everything else, each item opens on GitHub with one key.",
  ],
  [
    "What can't it do with a read-only token?",
    <>
      It can't approve, comment, assign or re-run checks for you; each item still opens on GitHub with one key. GitHub also hides some check
      results on private repos from these tokens, and the app says so where that happens. For all of it, start it with{" "}
      <Code>pnpm start --gh</Code>. That uses the GitHub CLI's sign-in, which can usually change your repos, as you can yourself.
    </>,
  ],
  [
    "What does it cost?",
    <>
      Nothing. It's open source under the AGPL license: you can use, change and share it, and whoever offers a changed version to others has
      to share that code too. If it helps you, you can{" "}
      <a href={SPONSOR} className="text-blue underline underline-offset-4">
        sponsor it on GitHub
      </a>
      .
    </>,
  ],
  [
    "Can I host it, to use it on my phone?",
    <>
      Yes, on your own Cloudflare account and with a GitHub App of your own. It's more work to set up. The{" "}
      <a href={`${SOURCE}#deploying-to-cloudflare`} className="text-blue underline underline-offset-4">
        steps are in the README
      </a>
      .
    </>,
  ],
];

const NAV: [href: string, label: string][] = [
  ["#inbox", "Features"],
  ["#access", "Access"],
  ["#questions", "Questions"],
];

function Welcome() {
  return (
    <>
      <a
        href="#main"
        className="sr-only rounded-md bg-foreground px-3 py-1.5 text-sm font-medium text-background focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-50"
      >
        Skip to the content
      </a>
      <header className="sticky top-0 z-20 border-b bg-background/92 backdrop-blur-sm">
        <div className={cn(WIDTH, "flex h-16 items-center gap-2")}>
          <Brand />
          <nav aria-label="On this page" className="mr-2 ml-auto flex gap-6 text-[15px] text-fg-body max-md:hidden">
            {NAV.map(([href, label]) => (
              <a key={href} href={href} className="rounded-sm hover:text-foreground">
                {label}
              </a>
            ))}
          </nav>
          <span className="max-md:ml-auto">
            <ThemeToggle />
          </span>
          <Button asChild variant="outline">
            <a href="#run">Run it</a>
          </Button>
        </div>
      </header>

      <main id="main">
        <section className={cn(WIDTH, "grid items-center gap-x-16 gap-y-12 pt-12 pb-20 lg:grid-cols-[1.15fr_1fr] lg:pt-10")}>
          <div>
            <h1 className="text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.035em] sm:text-7xl">Your GitHub, most urgent first</h1>
            <p className="mt-6 max-w-[46ch] text-xl leading-relaxed text-fg-body">
              Reviews, failing pull requests, issues and security alerts from all your repos, in one list that keeps itself up to date.
              Free, open source, and it runs on your own computer.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
              <RunIt />
              <a
                href="#inbox"
                className="rounded-sm text-base font-medium underline decoration-line-strong underline-offset-6 hover:decoration-current"
              >
                See what it does
              </a>
            </div>
          </div>
          <TryIt />
        </section>

        <section id="inbox" className={cn(WIDTH, "scroll-mt-20")}>
          <Shot
            dark={inboxDark}
            light={inboxLight}
            size={[2880, 1800]}
            phone={{ dark: inboxPhoneDark, light: inboxPhoneLight, size: [780, 1520] }}
            alt="The inbox on the left, grouped by urgency, and the selected pull request beside it with its buttons, description, diff and facts"
          />
          <div className="mt-20 grid gap-x-16 gap-y-10 lg:grid-cols-[1fr_1.15fr]">
            <div>
              <H2>Work from the top</H2>
              <Lead>
                Every item is in one group only, in the order you'd want to deal with it. Once it's dealt with, it leaves. What can wait
                stays out of the way until you ask for it.
              </Lead>
            </div>
            <ol className="border-t">
              {GROUPS.map(([tone, name, what]) => (
                <li key={name} data-tone={tone} className="grid gap-x-6 border-b py-3.5 sm:grid-cols-[14rem_1fr] sm:items-baseline">
                  <span className="text-[17px] font-semibold text-tone">{name}</span>
                  <span className="text-[15px] text-fg-body">{what}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={cn(WIDTH, "mt-28 grid items-center gap-x-16 gap-y-10 sm:mt-36 lg:grid-cols-[1.15fr_1fr]")}>
          <LiveChanges />
          <div className="max-lg:order-first">
            <H2>See what changed, not just that it did</H2>
            <Lead>
              When checks finish or a review comes in, the old state is struck out beside the new one. The mark stays until you've seen it,
              so you miss nothing by looking away.
            </Lead>
          </div>
        </section>

        <section className={cn(WIDTH, "mt-28 sm:mt-36")}>
          <div className="grid gap-x-16 lg:grid-cols-2">
            <H2>Catch up on a week in one page</H2>
            <p className="mt-4 max-w-[58ch] text-lg leading-relaxed text-fg-body lg:mt-1">
              Press Summarize to see what changed in each repo, what broke and what got it passing again. Leaked secrets, unpinned actions,
              skipped tests and other changes that could be unsafe are picked out for you.
            </p>
          </div>
          <Shot
            className="mt-10"
            dark={changesDark}
            light={changesLight}
            size={[2240, 1488]}
            phone={{ dark: changesPhoneDark, light: changesPhoneLight, size: [780, 1408] }}
            alt="The What changed page: a summary per repo, with changes that could be unsafe listed first"
          />
        </section>

        <section className={cn(WIDTH, "mt-28 sm:mt-36")}>
          <div className="grid gap-x-16 lg:grid-cols-2">
            <H2>One tree tells you how it's going</H2>
            <p className="mt-4 max-w-[58ch] text-lg leading-relaxed text-fg-body lg:mt-1">
              It's full and green when little is open, and bare when a lot needs care. Health shows what moved it over the last 30 days, and
              what would help most now.
            </p>
          </div>
          <Shot
            className="mt-10"
            dark={healthDark}
            light={healthLight}
            size={[2240, 1488]}
            phone={{ dark: healthPhoneDark, light: healthPhoneLight, size: [780, 1408] }}
            alt="The Health page: the tree, the score over time, what moved it and what would lift it most"
          />
        </section>

        <section className={cn(WIDTH, "mt-28 sm:mt-36")}>
          <H2>Keep your hands on the keyboard</H2>
          <dl className="mt-8 grid grid-cols-2 gap-x-8 gap-y-7 border-t pt-7 sm:grid-cols-3 lg:grid-cols-5">
            {KEYS.map(([keys, what]) => (
              <div key={what}>
                <dt className="flex gap-1.5">
                  {keys.map((k) => (
                    <Kbd key={k} className="h-9 min-w-9 justify-center text-base">
                      {k}
                    </Kbd>
                  ))}
                </dt>
                <dd className="mt-2.5 text-[15px] text-fg-body">{what}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section
          id="run"
          aria-labelledby="run-title"
          className={cn(WIDTH, "mt-28 grid scroll-mt-24 gap-x-16 gap-y-10 sm:mt-36 lg:grid-cols-[1fr_1.15fr]")}
        >
          <div>
            <H2 id="run-title">Run it on your computer</H2>
            <Lead>
              There's nothing to sign up for. You give it a token that can only read, so it can't change anything in your repos, and it
              opens in your browser.
            </Lead>
            <p className="mt-6 text-[15px] text-fg-body">
              You need{" "}
              <a href="https://nodejs.org" className="text-blue underline underline-offset-4">
                Node.js
              </a>{" "}
              22.19 or newer and{" "}
              <a href="https://pnpm.io/installation" className="text-blue underline underline-offset-4">
                pnpm
              </a>
              .
            </p>
          </div>
          <ol className="min-w-0 space-y-7">
            <li>
              <h3 className="text-[17px] font-semibold">Get the code</h3>
              <Command>{`git clone ${SOURCE}.git`}</Command>
            </li>
            <li>
              <h3 className="text-[17px] font-semibold">Install it</h3>
              <Command>cd github-triage && pnpm install</Command>
            </li>
            <li>
              <h3 className="text-[17px] font-semibold">Start it</h3>
              <Command>pnpm start</Command>
              <p className="mt-4 text-[15px] text-fg-body">
                It asks for the token.{" "}
                <a href={TOKEN_URL} className="text-blue underline underline-offset-4">
                  Make one on GitHub
                </a>{" "}
                with the permissions already filled in, choose which repos it may read, and paste it.
              </p>
              <p className="mt-4 text-[15px] text-fg-body">Or look around on made-up data first, without a GitHub account:</p>
              <Command>pnpm start --demo</Command>
            </li>
          </ol>
        </section>

        <section id="access" aria-labelledby="access-title" className="mt-28 scroll-mt-16 border-y bg-card py-20 sm:mt-36">
          <div className={WIDTH}>
            <H2 id="access-title">You stay in charge of GitHub</H2>
            <div className="mt-10 grid gap-x-12 gap-y-10 md:grid-cols-3">
              {TRUST.map(([title, points]) => (
                <div key={title}>
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <ul className="mt-3 space-y-2.5 text-[15px] text-fg-body">
                    {points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="questions" className={cn(WIDTH, "scroll-mt-24 grid gap-x-16 gap-y-8 pt-24 lg:grid-cols-[1fr_1.6fr]")}>
          <H2>Questions</H2>
          <div className="border-t">
            {QUESTIONS.map(([question, answer]) => (
              <details key={question} className="group border-b">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4.5 text-[17px] font-medium">
                  {question}
                  <span
                    aria-hidden
                    className="text-2xl leading-none font-light text-muted-foreground group-open:rotate-45 motion-safe:transition-transform"
                  >
                    +
                  </span>
                </summary>
                <p className="max-w-[65ch] pb-6 leading-relaxed text-fg-body">{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={cn(WIDTH, "mt-28 flex flex-col items-center pb-24 text-center")}>
          <HealthTree value={100} className="w-64" />
          <div className="mt-8">
            <H2>See what's waiting on you</H2>
          </div>
          <RunIt className="mt-8" />
        </section>
      </main>

      <footer className="border-t">
        <div className={cn(WIDTH, "flex flex-wrap items-center gap-x-7 gap-y-3 py-8 text-sm text-muted-foreground")}>
          <p className="mr-auto">GitHub Triage is an independent project, not made or endorsed by GitHub.</p>
          <a href={SOURCE} className="hover:text-foreground">
            Source
          </a>
          <a href={`${SOURCE}/blob/main/SECURITY.md`} className="hover:text-foreground">
            Security
          </a>
          <a href={SPONSOR} className="hover:text-foreground">
            Sponsor
          </a>
          <a href={`${SOURCE}/blob/main/LICENSE`} className="hover:text-foreground">
            License
          </a>
        </div>
      </footer>
    </>
  );
}

mount(<Welcome />);
