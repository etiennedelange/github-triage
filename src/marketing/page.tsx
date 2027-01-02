// What the landing page and the sign-in screen share. Neither loads the app or needs a session.

import "../client/globals.css";

import { ThemeProvider } from "next-themes";
import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { Logo } from "@/components/triage/tree";
import { SOURCE_URL } from "@/lib/site";

export const SOURCE = SOURCE_URL;

export function mount(page: ReactNode) {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ThemeProvider attribute="data-theme" defaultTheme="dark" enableSystem disableTransitionOnChange>
        {page}
      </ThemeProvider>
    </StrictMode>,
  );
}

export function Brand({ health = 92 }: { health?: number }) {
  return (
    <a href="/welcome" className="flex items-center gap-2.5 rounded-md text-base font-semibold whitespace-nowrap">
      <Logo value={health} className="size-8.5" />
      GitHub Triage
    </a>
  );
}

/** GitHub's own mark, as its guidelines ask of a button that signs in with it. */
export const GitHubMark = () => (
  <svg aria-hidden viewBox="0 0 16 16" fill="currentColor" className="size-5!">
    <path d="M8 0c4.42 0 8 3.58 8 8a8.01 8.01 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27s-1.36.09-2 .27c-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
  </svg>
);
