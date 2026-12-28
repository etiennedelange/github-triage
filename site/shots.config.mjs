// The site's pictures, on the app's made-up data. `pnpm screenshots` takes them all; add names to take some.
// The live changes are in shots.live.config.mjs, because there the made-up people have to be doing things.
const ready = async (page) => {
  await page.locator("#emergency li").first().waitFor();
  await page.getByRole("status").filter({ hasText: "Live" }).waitFor();
};
const inbox = async (page) => {
  await ready(page);
  await page.locator("#review [data-row-link]").first().click();
  await page.getByLabel("Diff preview").waitFor();
  await page.getByText("What changes").first().waitFor();
};
const merge = async (page) => {
  await ready(page);
  await page.locator("#merge [data-row-link]").first().click();
  await page.getByText("change-229").first().waitFor();
  await page.keyboard.press("m");
  await page.getByRole("button", { name: "Merge", exact: true }).last().waitFor();
  await page.waitForTimeout(500);
};
const health = async (page) => {
  await page.getByText("Biggest gains left").waitFor();
  await page.getByText("Exposed Stripe API Key").waitFor();
  await page.waitForTimeout(1500);
};

const phone = { width: 390, height: 720, scale: 3 };
const both = (name, shot) => ({
  [`${name}-dark`]: { ...shot, dark: true, storage: { theme: "dark" } },
  [`${name}-light`]: { ...shot, dark: false, storage: { theme: "light" } },
});

export default {
  serve: { command: "MOCK_STILL=1 pnpm demo", cwd: "..", url: "http://127.0.0.1:5199" },
  out: "src/assets/shots",
  jobs: 2,
  defaults: { still: true },
  shots: {
    ...both("inbox", { width: 1440, height: 940, act: inbox }),
    ...both("merge", { width: 1300, height: 900, selector: "[role=dialog], [role=alertdialog]", act: merge }),
    ...both("health", { path: "/health", width: 1300, height: 800, act: health }),
    // What a phone gets in place of the two wide ones.
    ...both("inbox-phone", { ...phone, act: inbox }),
    ...both("health-phone", { ...phone, path: "/health", act: health }),
  },
};
