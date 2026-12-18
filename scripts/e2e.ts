// `pnpm e2e`: the garden in a real browser, on the fictional data `pnpm screenshots` uses. Checks
// what unit tests can't: plants are reachable by keyboard and labelled, the list opens on `l`,
// a panel key and a panel link, reduced motion keeps drawings still, and axe finds nothing on
// either paper. Nothing here touches your GitHub account.

import assert from "node:assert/strict";

import AxeBuilder from "@axe-core/playwright";
import { chromium, type Page, type WebSocketRoute } from "playwright";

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
    /** Before the page loads: routes, say. */
    setup?: (page: Page) => Promise<void>;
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
    await opts.setup?.(page);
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

/**
 * Stands in for the Hub's live socket, so a test can send the page a live change. `send` takes a
 * message without its seq: they're numbered in order, as the Hub does.
 */
function liveSocket() {
  let socket: WebSocketRoute | undefined;
  let seq = 0;
  return {
    route: (page: Page) =>
      page.routeWebSocket(/\/api\/live$/, (ws) => {
        // The page may reconnect: the socket that last said hello is the live one.
        ws.onMessage(() => {
          socket = ws;
          ws.send(JSON.stringify({ type: "welcome", seq }));
        });
      }),
    async send(msg: Record<string, unknown>) {
      for (let i = 0; !socket && i < 100; i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(socket, "the page never opened its live socket");
      socket.send(JSON.stringify({ ...msg, seq: ++seq, at: Date.now() }));
    },
  };
}

/** The first pull request of yours with failing checks, as the inbox API sends it. */
async function failingPr(page: Page): Promise<{ url: string } & Record<string, unknown>> {
  const inbox = await page.evaluate(() => fetch("/api/inbox").then((r) => r.json()));
  const found: unknown[] = [];
  const walk = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (o.kind === "pr" && o.checks === "failing") found.push(o);
      else Object.values(o).forEach(walk);
    }
  };
  walk(inbox);
  // One whose plant is drawn: a bed's cap may leave some in the seed packet.
  for (const pr of found as ({ url: string } & Record<string, unknown>)[])
    if (await page.locator(`[data-plant="${pr.url}"]`).count()) return pr;
  assert.fail("no drawn pull request with failing checks in the mock inbox");
}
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

  {
    const live = liveSocket();
    await check(
      "a live change morphs only the plant it touches",
      async (page) => {
        await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
        const pr = await failingPr(page);
        const plant = page.locator(`[data-plant="${pr.url}"]`);
        const before = await plant.getAttribute("aria-label");
        await live.send({ type: "item", item: { ...pr, checks: "passing" }, sections: ["mine"] });
        await page.locator("[data-changing]").first().waitFor({ timeout: 3_000 });
        assert.equal(await page.locator("[data-changing]").count(), 1);
        assert.equal(await page.locator(`[data-plant="${pr.url}"][data-changing]`).count(), 1);
        await page.locator("[data-changing]").waitFor({ state: "detached", timeout: 3_000 });
        assert.notEqual(await plant.getAttribute("aria-label"), before);
      },
      { reducedMotion: "no-preference", setup: live.route },
    );
  }

  {
    const live = liveSocket();
    await check(
      "a plant that's dealt with fades away",
      async (page) => {
        await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
        const pr = await failingPr(page);
        await live.send({ type: "gone", urls: [pr.url] });
        await page.locator(".garden-leaving").waitFor({ timeout: 2_000 });
        assert.equal(await page.locator(`[data-plant="${pr.url}"]`).count(), 0);
        await page.locator(".garden-leaving").waitFor({ state: "detached", timeout: 3_000 });
      },
      { reducedMotion: "no-preference", setup: live.route },
    );
  }

  {
    const live = liveSocket();
    await check(
      "a plant that arrives live sprouts",
      async (page) => {
        await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
        const pr = await failingPr(page);
        const url = `${pr.url.replace(/\/\d+$/, "")}/9999`;
        await live.send({ type: "item", item: { ...pr, url, number: 9999, title: "A brand new pull request" }, sections: ["mine"] });
        await page.locator(`[data-plant="${url}"][data-changing]`).waitFor({ timeout: 3_000 });
        await page.locator("[data-changing]").waitFor({ state: "detached", timeout: 3_000 });
      },
      { reducedMotion: "no-preference", setup: live.route },
    );
  }

  {
    const live = liveSocket();
    await check(
      "with reduced motion, a plant that's dealt with just goes",
      async (page) => {
        await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
        const pr = await failingPr(page);
        await live.send({ type: "gone", urls: [pr.url] });
        await page.locator(`[data-plant="${pr.url}"]`).waitFor({ state: "detached", timeout: 3_000 });
        assert.equal(await page.locator(".garden-leaving, [data-changing]").count(), 0);
      },
      { setup: live.route },
    );
  }

  {
    const live = liveSocket();
    await check(
      "with reduced motion, a live change just shows its end",
      async (page) => {
        await page.locator("[data-plant*='/security/']").first().waitFor({ timeout: 60_000 });
        const pr = await failingPr(page);
        const plant = page.locator(`[data-plant="${pr.url}"]`);
        const before = await plant.getAttribute("aria-label");
        await live.send({ type: "item", item: { ...pr, checks: "passing" }, sections: ["mine"] });
        await page.waitForFunction(
          ([url, label]) => document.querySelector(`[data-plant="${url}"]`)?.getAttribute("aria-label") !== label,
          [pr.url, before] as const,
        );
        assert.equal(await page.locator("[data-changing], .garden-leaving").count(), 0);
      },
      { setup: live.route },
    );
  }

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
