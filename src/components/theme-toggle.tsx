import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent);

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const toggle = () => setTheme(resolvedTheme === "dark" ? "light" : "dark");

  const label = `Switch to the ${resolvedTheme === "dark" ? "light" : "dark"} theme`;

  // The browser's own bar goes with the header.
  useEffect(() => {
    const panel = getComputedStyle(document.documentElement).getPropertyValue("--bg-elevated").trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", panel);
  }, [resolvedTheme]);

  return (
    <Button variant="ghost" size="icon-sm" aria-label={label} title={`${label} (${MAC ? "⌘⇧D" : "Ctrl Shift D"})`} onClick={toggle}>
      <Sun className="dark:hidden" />
      <Moon className="hidden dark:block" />
    </Button>
  );
}
