// The inbox a moment after other people did things: `pnpm screenshots:live`. Both are taken at once, as the
// made-up changes happen once and every open page gets them.
const changes = async (page) => {
  await page.getByText("Webhook signatures fail").first().waitFor();
  await page.waitForTimeout(6500); // The merged one folds away.
};
const shot = { width: 440, height: 940, scale: 3, act: changes };

export default {
  serve: { command: "pnpm demo", cwd: "..", url: "http://127.0.0.1:5199" },
  out: "src/assets/shots",
  jobs: 2,
  shots: {
    "live-dark": { ...shot, dark: true, storage: { theme: "dark" } },
    "live-light": { ...shot, storage: { theme: "light" } },
  },
};
