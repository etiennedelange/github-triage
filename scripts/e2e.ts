// `pnpm e2e`: the garden in a real browser, on the fictional data `pnpm screenshots` uses. Checks
// what unit tests can't: plants are reachable by keyboard and labelled, the list opens on `l`,
// a panel key and a panel link, reduced motion keeps drawings still, and axe finds nothing on
// either paper. Nothing here touches your GitHub account.

import assert from "node:assert/strict";

import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page } from "playwright";

import { APP, startApp } from "./screenshots/harness.ts";

const stop = await startApp();
const browser = await chromium.launch();
let failed = 0;

async function check(
  name: string,
  fn: (page: Page) => Promise<void>,
  opts: {
    theme?: "dark" | "light";
    reducedMotion?: "reduce" | "no-preference";
    list?: "open" | "closed";
    path?: string;
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: opts.reducedMotion ?? "reduce",
  });
  const page = await context.newPage();
  await page.addInitScript(
    ([theme, list]) => {
      // Once per test, not on every reload: a reload must keep what the page remembered.
      if (sessionStorage.getItem("e2e")) return;
      sessionStorage.setItem("e2e", "1");
      localStorage.setItem("theme", theme);
      localStorage.setItem("triage-list", list);
    },
    [opts.theme ?? "dark", opts.list ?? "closed"] as const,
  );
  try {
    await page.goto(APP + (opts.path ?? "/"));
    await page.locator("[data-plant]").first().waitFor({ timeout: 60_000 });
    await fn(page);
    console.log(`ok   ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n     ${(err as Error).message.split("\n").join("\n     ")}`);
  } finally {
    await context.close();
  }
}

const plants = (page: Page) => page.locator("[data-plant]");
const focusedPlant = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("data-plant") ?? null);

try {
  await check("every plant is a labelled link", async (page) => {
    const labels = await plants(page).evaluateAll((els) => els.map((e) => [e.getAttribute("aria-label"), e.getAttribute("href")]));
    assert.ok(labels.length >= 10, `only ${labels.length} plants`);
    for (const [label, href] of labels) {
      assert.ok(label && label.length > 10, `unlabelled plant ${href}`);
      assert.ok(href?.startsWith("https://"), `plant without a link: ${label}`);
    }
  });

  await check("j and k move between plants, and focus shows the plant's card", async (page) => {
    await page.keyboard.press("j");
    const first = await focusedPlant(page);
    assert.ok(first, "j focused no plant");
    await page.locator(".sketch-card").first().waitFor();
    await page.keyboard.press("j");
    const second = await focusedPlant(page);
    assert.ok(second && second !== first, "j didn't move on");
    await page.keyboard.press("k");
    assert.equal(await focusedPlant(page), first);
  });

  await check("tend first focuses the most urgent plant", async (page) => {
    await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
    await page.getByRole("navigation", { name: "Tend first" }).getByRole("button").first().click();
    const id = await focusedPlant(page);
    assert.ok(id?.includes("/security/"), `focused ${id}, not the critical alert`);
  });

  await check("l shows and hides the list, and the choice is remembered", async (page) => {
    assert.equal(await page.locator("#panels").count(), 0);
    await page.keyboard.press("l");
    await page.locator("#panels").waitFor();
    await page.reload();
    await page.locator("#panels").waitFor();
    await page.keyboard.press("l");
    await page.locator("#panels").waitFor({ state: "detached" });
  });

  await check("a panel key opens the list at that panel", async (page) => {
    await page.keyboard.press("2");
    await page.locator("#mine").waitFor();
    await page.waitForFunction(() => document.activeElement?.closest("#mine"));
  });

  await check(
    "arriving with a panel link opens the list there",
    async (page) => {
      await page.locator("#review").waitFor({ timeout: 60_000 });
      assert.equal(await page.getByRole("button", { name: "hide the list" }).count(), 1);
    },
    { path: "/#review" },
  );

  await check("Tab from a plant goes into its card, and Escape puts the card away", async (page) => {
    const plant = page.locator("[data-plant*='/issues/']").first();
    await plant.focus();
    await page.locator("[data-card]").waitFor();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest("[data-card]")), true);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("[data-card]").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute("data-plant")), true);
  });

  await check(
    "a repo filter draws one bed",
    async (page) => {
      const beds = await page.locator("section[aria-labelledby^='bed-']").count();
      assert.equal(beds, 1);
    },
    { path: "/?repo=acme/api" },
  );

  await check("reduced motion keeps every drawing still", async (page) => {
    // One plant, once everything has loaded: other plants arriving mustn't count as motion.
    await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
    const id = await plants(page).first().getAttribute("data-plant");
    const path = page.locator(`[data-plant="${id}"] path`).first();
    const before = await path.getAttribute("d");
    await page.waitForTimeout(800);
    assert.equal(await path.getAttribute("d"), before);
  });

  await check(
    "without reduced motion the pencil boils",
    async (page) => {
      const before = await page.locator("[data-plant] path").first().getAttribute("d");
      await page.waitForFunction((d) => document.querySelector("[data-plant] path")?.getAttribute("d") !== d, before, { timeout: 2000 });
    },
    { reducedMotion: "no-preference" },
  );

  for (const theme of ["dark", "light"] as const) {
    for (const list of ["closed", "open"] as const) {
      await check(
        `axe finds nothing on ${theme} paper, list ${list}`,
        async (page) => {
          if (list === "open") await page.locator("#panels").waitFor();
          await page.evaluate(() => document.fonts.ready);
          const { violations } = await new AxeBuilder({ page }).analyze();
          assert.deepEqual(
            violations.map(
              (v) => `${v.id}: ${v.nodes.length} × ${v.nodes[0]?.target.join(" ")} (${v.nodes[0]?.failureSummary?.split("\n")[1]?.trim()})`,
            ),
            [],
          );
        },
        { theme, list },
      );
    }
  }
} finally {
  await browser.close();
  stop();
}
if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
