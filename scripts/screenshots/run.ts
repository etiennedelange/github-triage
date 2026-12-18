// `pnpm screenshots`: renders the dashboard with fictional data and saves light and dark
// screenshots to docs/screenshots/. Nothing here touches your GitHub account or .dev.vars.

import { mkdir } from "node:fs/promises";

import { chromium } from "playwright";

import { APP, startApp } from "./harness.ts";

const OUT = "docs/screenshots";

await mkdir(OUT, { recursive: true });
const stop = await startApp();

let browser;
try {
  browser = await chromium.launch().catch((err: Error) => {
    throw new Error(`${err.message}\n\nInstall the browser with: pnpm exec playwright install chromium`);
  });

  // The garden (the list closed, as it opens by default) and the list under it, on both papers.
  for (const theme of ["light", "dark"] as const) {
    for (const view of ["garden", "dashboard"] as const) {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1080 },
        deviceScaleFactor: 2,
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      await page.addInitScript(
        ([t, list]) => {
          localStorage.setItem("theme", t);
          localStorage.setItem("triage-list", list);
        },
        [theme, view === "dashboard" ? "open" : "closed"] as const,
      );
      await page.goto(APP);
      await page.getByText("@demo").waitFor();
      // Alerts are in once the Hub's background scan lands: as rows, or as pests in the garden.
      await page
        .locator(view === "dashboard" ? "#security li a" : "[data-plant*='/security/']")
        .first()
        .waitFor({ timeout: 60_000 });
      await page.getByRole("status").filter({ hasText: "Live" }).waitFor();
      await page.evaluate(() => document.fonts.ready);
      // The whole board: grow the viewport to fit it, so the sticky status bar lands at the real bottom
      // instead of covering a panel (a fullPage capture still draws it at the first screen's edge).
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width: page.viewportSize()!.width, height });
      await page.screenshot({ path: `${OUT}/${view}-${theme}.png` });
      console.log(`saved ${OUT}/${view}-${theme}.png`);
      if (view === "garden") {
        // A plant's card, as focus or hover shows it.
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.locator("[data-plant*='/pull/']").nth(2).focus();
        await page.locator("[data-plant] ~ * .sketch-card, section .sketch-card").first().waitFor();
        await page.screenshot({ path: `${OUT}/garden-card-${theme}.png` });
        console.log(`saved ${OUT}/garden-card-${theme}.png`);
      }
      await page.close();
    }
  }
} finally {
  await browser?.close();
  stop();
}
