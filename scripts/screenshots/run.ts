// `pnpm screenshots`: renders the workbench with fictional data and saves light and dark
// screenshots to docs/screenshots/. Nothing here touches your GitHub account or .dev.vars.

import { mkdir } from "node:fs/promises";

import { chromium } from "playwright";

import { startApp } from "./app.ts";

const OUT = "docs/screenshots";
await mkdir(OUT, { recursive: true });
const app = await startApp(5199);

let browser;
try {
  browser = await chromium.launch().catch((err: Error) => {
    throw new Error(`${err.message}\n\nInstall the browser with: pnpm exec playwright install chromium`);
  });
  for (const theme of ["light", "dark"] as const) {
    const page = await browser.newPage({
      viewport: { width: 1512, height: 1060 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      reducedMotion: "reduce",
    });
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    await page.goto(app.url);
    await page.getByText("@demo").waitFor();
    await page.locator("#emergency li").first().waitFor({ timeout: 60_000 }); // once the Hub's background scan lands
    await page.getByRole("status").filter({ hasText: "Live" }).waitFor();
    // The first review: a pull request shows the most in the inspector.
    await page.locator("#review [data-row-link]").first().click();
    await page.getByLabel("Diff preview").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${OUT}/dashboard-${theme}.png` });
    console.log(`saved ${OUT}/dashboard-${theme}.png`);
    await page.close();
  }
} finally {
  await browser?.close();
  app.stop();
}
