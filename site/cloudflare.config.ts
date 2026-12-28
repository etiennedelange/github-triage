import { defineConfig } from "cf/config";

// A static site: `cf` is given the built folder, so there is no entrypoint.
export default defineConfig({
  worker: { name: "github-triage-site", compatibilityDate: "2026-12-01", workersDev: true, previewUrls: true },
});
