import { fileURLToPath } from "node:url";

import { defineConfig } from "astro/config";

/** The app's stylesheet has rules only Tailwind reads. */
const withoutTailwind = { postcssPlugin: "without-tailwind", AtRule: { theme: (rule) => rule.remove(), utility: (rule) => rule.remove() } };

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  site: process.env.SITE_URL ?? "https://github-triage-site.etiennedelange.workers.dev",
  build: { inlineStylesheets: "always" },
  vite: {
    // The tree, the score and the colours are the app's own files. What they import comes from this folder,
    // because Cloudflare installs only the site.
    resolve: {
      alias: {
        "@fontsource-variable/ibm-plex-sans": here("./node_modules/@fontsource-variable/ibm-plex-sans"),
        "@fontsource/ibm-plex-mono": here("./node_modules/@fontsource/ibm-plex-mono"),
        zod: here("./node_modules/zod"),
        "@": here("../src"),
      },
    },
    css: { postcss: { plugins: [withoutTailwind] } },
    // The tree needs one small function of the app's rules, not the validation that stands beside it (60 KB).
    build: { rolldownOptions: { treeshake: { moduleSideEffects: [{ test: /\/src\/lib\/|\/zod\//, sideEffects: false }] } } },
    server: { fs: { allow: [here("..")] } },
  },
});
