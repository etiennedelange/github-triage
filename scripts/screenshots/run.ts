// `pnpm screenshots`: renders the workbench with fictional data and saves light and dark
// screenshots to docs/screenshots/, and the landing page's to src/marketing/shots/ and the link preview to public/. Nothing here touches your GitHub account or .dev.vars.

import { mkdir, writeFile } from "node:fs/promises";

import { chromium, type Locator, type Page } from "playwright";

import { startApp } from "./app.ts";

const OUT = "docs/screenshots";
const SHOTS = "src/marketing/shots";
await mkdir(OUT, { recursive: true });
await mkdir(SHOTS, { recursive: true });

const DESKTOP = { width: 1120, height: 800 };
/** Below 40rem the landing page shows these instead: the wide ones would be too small to read. */
const PHONE = { width: 390, height: 760 };

/** As WebP, a fifth of the size: these are downloaded by everyone who opens the landing page. The browser converts it. */
async function shoot(page: Page, of: Page | Locator, name: string) {
  const png = (await of.screenshot()).toString("base64");
  const webp = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [image.naturalWidth, image.naturalHeight];
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return canvas.toDataURL("image/webp", 0.88).split(",")[1];
  }, png);
  await writeFile(`${SHOTS}/${name}.webp`, Buffer.from(webp, "base64"));
  console.log(`saved ${SHOTS}/${name}.webp`);
}
process.env.MOCK_STILL = "1";
const app = await startApp(5199);

let browser;
try {
  // PLAYWRIGHT_CHROMIUM: a browser you already have, if not Playwright's own.
  browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM }).catch((err: Error) => {
    throw new Error(`${err.message}\n\nInstall the browser with: pnpm exec playwright install chromium`);
  });
  for (const theme of ["light", "dark"] as const) {
    const page = await browser.newPage({
      viewport: { width: 1512, height: 1060 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      reducedMotion: "reduce",
    });
    await page.addInitScript((t) => {
      localStorage.setItem("theme", t);
      localStorage.setItem("triage-toured", "true");
    }, theme);
    await page.goto(app.url);
    await page.locator("#emergency li").first().waitFor({ timeout: 60_000 }); // once the Hub's background scan lands
    await page.getByRole("status").filter({ hasText: "Live" }).waitFor();
    // The first review: a pull request shows the most in the inspector.
    await page.locator("#review [data-row-link]").first().click();
    await page.getByLabel("Diff preview").waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${OUT}/dashboard-${theme}.png` });
    console.log(`saved ${OUT}/dashboard-${theme}.png`);

    await page.setViewportSize({ width: 1440, height: 900 });
    await shoot(page, page, `inbox-${theme}`);
    await page.setViewportSize(PHONE);
    await page.locator("#stream").evaluate((el) => el.scrollTo({ top: 0 }));
    await shoot(page, page, `inbox-phone-${theme}`);

    await page.setViewportSize(DESKTOP);
    await page.goto(`${app.url}/health`);
    await page.getByRole("img", { name: /^A tree for a health/ }).waitFor();
    await shoot(page, page.locator("#stream"), `health-${theme}`);
    await page.setViewportSize(PHONE);
    await shoot(page, page.locator("#stream"), `health-phone-${theme}`);
    await page.setViewportSize(DESKTOP);

    await page.goto(`${app.url}/changes`);
    await page.getByRole("button", { name: /^Summarize/ }).click();
    await page.getByText("Could be unsafe").first().waitFor({ timeout: 90_000 });
    // The board with the counts goes once every review is in.
    const counting = page.getByText(/^of \d+ reviewed$/).first();
    await counting.waitFor({ timeout: 30_000 });
    await counting.waitFor({ state: "hidden", timeout: 90_000 });
    await shoot(page, page.locator("#stream"), `changes-${theme}`);
    await page.setViewportSize(PHONE);
    await shoot(page, page.locator("#stream"), `changes-phone-${theme}`);
    await page.setViewportSize(DESKTOP);
    await page.close();
  }

  // What a shared link shows: the top of the landing page.
  const card = await browser.newPage({ viewport: { width: 1200, height: 630 }, colorScheme: "dark", reducedMotion: "reduce" });
  await card.goto(`${app.url}/welcome`);
  await card.evaluate(() => document.fonts.ready);
  await card.screenshot({ path: "public/og-image.png" });
  console.log("saved public/og-image.png");
} finally {
  await browser?.close();
  app.stop();
}
