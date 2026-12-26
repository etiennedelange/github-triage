// The Dispatch design demo: src/dispatch on its own, with no Worker. `pnpm dispatch` serves it, and
// `pnpm dispatch:build` writes it to dist/dispatch/index.html as one file that opens without a server.

import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite-plus";

const path = (to: string) => fileURLToPath(new URL(`../../${to}`, import.meta.url));

/** Moves the built script and stylesheet into the page. */
const oneFile = (): Plugin => ({
  name: "one-file",
  apply: "build",
  enforce: "post",
  generateBundle(_, bundle) {
    const page = Object.values(bundle).find((f) => f.fileName.endsWith(".html"));
    if (page?.type !== "asset") return;
    let html = String(page.source);
    for (const file of Object.values(bundle)) {
      const name = file.fileName.replaceAll(".", "\\.");
      if (file.type === "chunk") {
        const code = file.code.replaceAll("</script", "<\\/script");
        html = html.replace(new RegExp(`<script[^>]*${name}[^>]*></script>`), "");
        html = html.replace("</body>", () => `<script type="module">${code}</script>\n  </body>`);
      } else if (file.fileName.endsWith(".css")) {
        html = html.replace(new RegExp(`<link[^>]*${name}[^>]*>`), () => `<style>${String(file.source)}</style>`);
      } else continue;
      delete bundle[file.fileName];
    }
    page.source = html;
  },
});

export default defineConfig({
  root: path("src/dispatch"),
  publicDir: false,
  base: "./",
  plugins: [react({ compiler: true }), tailwindcss(), oneFile()],
  resolve: { alias: { "@": path("src") } },
  server: { host: "127.0.0.1", port: 5198 },
  build: { outDir: path("dist/dispatch"), emptyOutDir: true, assetsInlineLimit: 1_000_000 },
});
