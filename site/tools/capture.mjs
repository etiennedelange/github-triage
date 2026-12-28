#!/usr/bin/env node
// Takes the product screenshots listed in shots.config.mjs. Copied into each project by the marketing-site skill.
//
//   npm run screenshots              every shot
//   npm run screenshots -- hero day  only these
//   npm run screenshots -- --list    what there is
//   npm run screenshots -- --local   in this computer's own Chromium instead of Cloudflare's
//
// The browser is Cloudflare Browser Run (https://developers.cloudflare.com/browser-run/). It needs Playwright here to steer it
// (`npm i -D playwright`; Claude's cloud sessions have it), and two environment variables:
//   CLOUDFLARE_ACCOUNT_ID
//   CLOUDFLARE_API_TOKEN     with only the permission "Browser Run - Edit"
// An app that runs only on this computer works too: its files are handed to the browser from here. Its WebSockets are not,
// so mock those in `prepare`. Browser Run has no WebGL: take 3D pages with --local, or `browser: "local"` in the config.
//
// shots.config.mjs exports:
//   serve   { dir }            a folder of static files, relative to the config
//           { command, url }   or a dev server to start, and the address to wait for
//           { url }            or something that is already running or deployed
//   out     where the pictures go, relative to the config
//   browser "local" to always use this computer's Chromium (needs `npx playwright install chromium`)
//   jobs    how many to take at once (default 1; software-drawn 3D is slow, and more jobs make each one slower)
//   defaults, and shots: { name: settings }, where the settings are
//     path      address after the base url
//     width, height, scale (default 1440 x 900 at 2)
//     dark, still   ask for the dark theme; ask for reduced motion
//     now       the date and time the page believes it is, so that shots repeat
//     storage   localStorage entries
//     prepare   async (page) => before the page loads: mock its data here (page.route, page.routeWebSocket)
//     act       async (page) => once it has loaded: click, wait, move the camera
//     freeze    stop animation frames just before the picture. Needed for heavy WebGL scenes, or the screenshot times out
//     selector  take only this element
//     format    "webp" (default) or "png" (for social cards: link previews do not reliably show WebP)
//     quality   0 to 1, for webp (default 0.95)
//     timeout   milliseconds for each step (default 60000)
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  fail("Playwright is missing. Run: npm i -D playwright");
}

const args = process.argv.slice(2),
  flag = args.indexOf("--local"),
  forced = flag >= 0 && !!args.splice(flag, 1),
  at = args.indexOf("--config");
const file = resolve(at < 0 ? "shots.config.mjs" : args.splice(at, 2)[1]),
  here = dirname(file);
if (!existsSync(file)) fail(`No ${file}. Use --config to say where it is.`);
const config = (await import(pathToFileURL(file))).default,
  names = Object.keys(config.shots);
if (args.includes("--list")) {
  for (const n of names) console.log(n);
  process.exit(0);
}
const unknown = args.filter((a) => !names.includes(a));
if (unknown.length) fail(`Unknown: ${unknown.join(", ")}. There are: ${names.join(", ")}`);
const wanted = args.length ? names.filter((n) => args.includes(n)) : names;

const out = resolve(here, config.out ?? "shots");
mkdirSync(out, { recursive: true });
const local = forced || config.browser === "local",
  token = process.env.CLOUDFLARE_API_TOKEN,
  account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!local && !(token && account))
  fail(
    "Browser Run needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (permission: Browser Run - Edit). To use this computer's own browser instead, add --local.",
  );
const { base, stop } = await serve(config.serve);
const browser = await open();
let failed = 0;
try {
  const queue = [...wanted];
  await Promise.all(
    Array.from({ length: Math.min(config.jobs ?? 1, queue.length) }, async () => {
      while (queue.length) await take(queue.shift());
    }),
  );
} finally {
  await browser.close();
  stop();
}
process.exit(failed ? 1 : 0);

async function open() {
  if (local) return chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const url =
    process.env.BROWSER_RUN_URL ?? `wss://api.cloudflare.com/client/v4/accounts/${account}/browser-run/devtools/browser?keep_alive=120000`;
  try {
    return await chromium.connectOverCDP(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch (e) {
    stop();
    fail(`Browser Run did not open a browser. ${e.message.split("\n")[0].replaceAll(token, "[token]")}`);
  }
}

async function take(name) {
  const o = {
      path: "/",
      width: 1440,
      height: 900,
      scale: 2,
      format: "webp",
      quality: 0.95,
      timeout: 60000,
      ...config.defaults,
      ...config.shots[name],
    },
    began = Date.now();
  const context = await browser.newContext({
    viewport: { width: o.width, height: o.height },
    deviceScaleFactor: o.scale,
    colorScheme: o.dark ? "dark" : "light",
    reducedMotion: o.still ? "reduce" : "no-preference",
  });
  const errors = [];
  try {
    context.setDefaultTimeout(o.timeout);
    // Cloudflare's browser cannot reach an address on this computer, so those requests are answered from here.
    if (!local && ["localhost", "127.0.0.1"].includes(new URL(base).hostname))
      await context.route(
        (u) => u.origin === new URL(base).origin,
        async (r) => {
          try {
            await r.fulfill({ response: await r.fetch() });
          } catch {
            await r.abort().catch(() => {});
          }
        },
      );
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(
      ({ storage, now }) => {
        if (now) {
          // only Date moves. Playwright's own clock also stops performance.now(), and pages that time their work by it never finish
          const Real = Date,
            off = now - Real.now();
          window.Date = class extends Real {
            constructor(...a) {
              if (a.length) super(...a);
              else super(Real.now() + off);
            }
            static now() {
              return Real.now() + off;
            }
          };
        }
        for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
        const next = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = (f) =>
          window.__frozen
            ? 0
            : next((t) => {
                if (!window.__frozen) f(t);
              });
      },
      { storage: o.storage ?? {}, now: o.now ? new Date(o.now).getTime() : 0 },
    );
    await o.prepare?.(page);
    await page.goto(new URL(o.path, base).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    await o.act?.(page);
    if (o.freeze)
      await page.evaluate(() => {
        window.__frozen = true;
      });
    await page.mouse.move(0, 0); // so that nothing is hovered
    const png = await (o.selector ? page.locator(o.selector) : page).screenshot({ type: "png", animations: "disabled" });
    const bytes = o.format === "png" ? png : await webp(png, o.quality),
      path = join(out, `${name}.${o.format}`);
    writeFileSync(path, bytes);
    console.log(
      `${name}: ${o.width}x${o.height} at ${o.scale}, ${Math.round(bytes.length / 1024)} KB, ${Math.round((Date.now() - began) / 1000)} s`,
    );
  } catch (e) {
    failed++;
    console.error(`${name}: FAILED after ${Math.round((Date.now() - began) / 1000)} s. ${e.message.split("\n")[0]}`);
  } finally {
    for (const e of new Set(errors)) console.error(`${name}: the page reported: ${e.split("\n")[0]}`);
    await context.close();
  }
}

/** Chromium writes WebP itself, so no image library is needed. */
async function webp(png, quality) {
  const page = await browser.newPage();
  try {
    const url = await page.evaluate(
      async ([data, q]) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()),
          c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
        c.getContext("2d").drawImage(img, 0, 0);
        return c.toDataURL("image/webp", q);
      },
      [png.toString("base64"), quality],
    );
    if (!url.startsWith("data:image/webp")) throw new Error("too large for WebP: lower the scale");
    return Buffer.from(url.split(",")[1], "base64");
  } finally {
    await page.close();
  }
}

async function serve(how) {
  if (how.dir) {
    const root = resolve(here, how.dir),
      types = {
        ".html": "text/html",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".webp": "image/webp",
        ".jpg": "image/jpeg",
        ".woff2": "font/woff2",
        ".wasm": "application/wasm",
      };
    const server = createServer((q, r) => {
      let path = join(root, decodeURIComponent(new URL(q.url, "http://x").pathname));
      if (path !== root && !path.startsWith(root + sep)) {
        r.writeHead(403).end();
        return;
      }
      if (existsSync(path) && statSync(path).isDirectory()) path = join(path, "index.html");
      if (!existsSync(path)) {
        r.writeHead(404).end();
        return;
      }
      r.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
      createReadStream(path).pipe(r);
    });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    return { base: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() };
  }
  if (!how.command) return { base: how.url, stop() {} };
  const child = spawn(how.command, {
    cwd: resolve(here, how.cwd ?? "."),
    shell: true,
    detached: true,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const stop = () => {
    try {
      process.kill(-child.pid);
    } catch {
      /* it has stopped already */
    }
  };
  let gone = false;
  child.on("exit", () => {
    gone = true;
  });
  for (let i = 0; i < 240; i++) {
    if (gone) fail(`"${how.command}" stopped before it answered.`);
    try {
      await fetch(how.url);
      return { base: how.url, stop };
    } catch {
      await new Promise((ok) => setTimeout(ok, 500));
    }
  }
  stop();
  fail(`${how.url} did not answer within two minutes.`);
}

function fail(why) {
  console.error(why);
  process.exit(1);
}
