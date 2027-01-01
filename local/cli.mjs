#!/usr/bin/env node
// The app on your own computer: the same Worker and Hub as on Cloudflare, run by Cloudflare's open source runtime.
// It answers on this machine only, and reads GitHub with a token you paste, or the one `gh` has. Plain JavaScript, as Node runs it
// as it is from the published package (scripts/pack.ts).

import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { TOKEN_URL } from "./token.mjs";

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const WORKER = join(DIST, "github_triage");
/** Always the same, as the browser keeps what you snoozed and your layout per address. */
const PORT = 4733;
const HOST = "127.0.0.1";
/** The way out some networks and sandboxes ask for. They may also put the real token in place of a stand-in there. */
const BEHIND_PROXY = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy);

const HELP = `GitHub Triage, on your own computer.

Usage: github-triage [options]

  --demo          Look around on made-up data. Needs no GitHub account.
  --gh            Use the GitHub CLI's sign-in, without asking. It can usually change your repos
  --ask           Ask for a token, even if GH_TOKEN is set
  --orgs <list>   Organizations to cover besides your own account, such as acme,acme-labs
  --port <number> Another port than ${PORT}
  --host <ip>     Listen elsewhere than on this computer only. In a container: 0.0.0.0,
                  with the port published to 127.0.0.1
  --no-open       Don't open the browser
  --verbose       Show what the app logs
  --help          Show this

It asks for a token that can only read, and keeps it in memory. To skip the question, set
GH_TOKEN, or add --gh.
`;

/** Something the person can put right: said without a stack trace. */
class Problem extends Error {}

/**
 * Tokens are kept in memory only; this holds the lists and the history. One folder per account.
 * @param {string | number} account
 * @param {{ platform?: string, env?: Record<string, string | undefined>, home?: string }} [machine]
 */
export function dataDir(account, { platform = process.platform, env = process.env, home = homedir() } = {}) {
  const base =
    platform === "win32"
      ? (env.LOCALAPPDATA ?? join(home, "AppData", "Local"))
      : platform === "darwin"
        ? join(home, "Library", "Application Support")
        : env.XDG_DATA_HOME || join(home, ".local", "share");
  return join(base, "github-triage", String(account));
}

export function readOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        demo: { type: "boolean", default: false },
        gh: { type: "boolean", default: false },
        ask: { type: "boolean", default: false },
        orgs: { type: "string", default: process.env.TRIAGE_OWNERS ?? "" },
        port: { type: "string", default: String(PORT) },
        host: { type: "string", default: HOST },
        open: { type: "boolean", default: true },
        verbose: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
      allowNegative: true,
    }));
  } catch (err) {
    throw new Problem(`${err.message}\nSee --help.`, { cause: err });
  }
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Problem(`${values.port} isn't a port number.`);
  if (values.gh && values.ask) throw new Problem("Use --gh or --ask, not both.");
  return { ...values, port };
}

/** The GitHub CLI's, or undefined if it's not installed or not signed in. */
function ghToken() {
  try {
    // Not the one in GH_TOKEN, which `gh` would otherwise repeat.
    const { GH_TOKEN: _, GITHUB_TOKEN: __, ...env } = process.env;
    const token = execFileSync("gh", ["auth", "token", "--hostname", "github.com"], {
      encoding: "utf8",
      env,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return token.trim() || undefined;
  } catch {
    return undefined;
  }
}

const CAN_ASK = Boolean(process.stdin.isTTY && process.stdout.isTTY);

/**
 * What's typed isn't shown, and never reaches the shell's history.
 * @returns {Promise<string>}
 */
function ask(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
    const input = createInterface({ input: process.stdin, output: silent, terminal: true });
    let answered = false;
    input.question("", (answer) => {
      answered = true;
      input.close();
      console.log();
      resolve(answer.trim());
    });
    // Ctrl+C or Ctrl+D.
    input.once("close", () => {
      if (answered) return;
      console.log();
      process.exit(130);
    });
  });
}

/** @returns {Promise<{ token: string, from: "env" | "gh" | "asked" }>} */
async function findToken({ gh, ask: always }) {
  const set = process.env.GH_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim();
  if (gh) {
    const token = ghToken();
    if (token) return { token, from: "gh" };
    throw new Problem("The GitHub CLI isn't installed, or not signed in. Run gh auth login, or leave out --gh to paste a token.");
  }
  if (set && !always) return { token: set, from: "env" };
  if (!CAN_ASK) throw new Problem("There's no GitHub token. Set GH_TOKEN, or add --gh to use the GitHub CLI's sign-in.");
  return askForToken();
}

/** @returns {Promise<{ token: string, from: "gh" | "asked" }>} */
async function askForToken() {
  const token = ghToken();
  console.log(
    "\nUse a token that can only read, so nothing here can change your repos.\n\n" +
      `  1. Open this page. The permissions are filled in:\n\n     ${TOKEN_URL}\n\n` +
      "  2. Under Repository access, choose All repositories, or the ones you want\n" +
      "  3. Generate the token, and copy it\n",
  );
  const pasted = await ask(
    token
      ? "Paste it here, or press Enter to use the GitHub CLI's sign-in, which can usually change your repos: "
      : "Paste it here (it won't show), then press Enter: ",
  );
  if (pasted) return { token: pasted, from: "asked" };
  if (token) return { token, from: "gh" };
  throw new Problem("No token. Run this again when you have one, or add --demo to look around first.");
}

/** What's known about what the token may do. Only GitHub knows the permissions of a fine-grained one. */
export function describeToken(token, from) {
  if (from === "gh") return "Using the GitHub CLI's sign-in, which can usually change your repos.";
  if (token.startsWith("github_pat_")) return "Using a fine-grained token: it can do what you allowed when you made it.";
  return `Using ${from === "env" ? "the token in GH_TOKEN or GITHUB_TOKEN" : "the token you pasted"}. It may be able to change your repos.`;
}

/** Whose token it is, or undefined if GitHub doesn't accept it. Asked before anything opens. */
async function whoAmI(token, fetch) {
  const api = process.env.GITHUB_API_URL || "https://api.github.com";
  let res;
  try {
    res = await fetch(`${api}/user`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "github-triage" },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new Problem("Couldn't reach GitHub. Check your connection, then try again.", { cause: err });
  }
  if (res.status === 401) return undefined;
  if (!res.ok) throw new Problem(`GitHub answered with an error (${res.status}). Try again in a moment.`);
  const { id, login } = await res.json();
  return { id, login };
}

/** Node and the runtime don't look at the proxy settings themselves. */
async function proxied() {
  const [{ EnvHttpProxyAgent }, { fetch, Response }] = await Promise.all([import("undici"), import("miniflare")]);
  const dispatcher = new EnvHttpProxyAgent();
  /** @type {(input: any, init?: any) => Promise<any>} */
  const go = (input, init) => fetch(input, { ...init, dispatcher });
  return {
    fetch: go,
    /** What the runtime sends out. The answer arrives unpacked, so it mustn't say that it's packed. */
    outboundService: async (request) => {
      const res = await go(request);
      const headers = new Headers(res.headers);
      headers.delete("Content-Encoding");
      headers.delete("Content-Length");
      return new Response(res.body, { status: res.status, statusText: res.statusText, headers: [...headers] });
    },
  };
}

const isTaken = (port) =>
  new Promise((resolve) => {
    const socket = connect({ host: HOST, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

function openBrowser(url) {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  // No browser to open, as over SSH: the address is printed anyway.
  execFile(command, args, () => {});
}

/** The built Worker's files. Anything else in there, such as `.dev.vars`, stays out. */
function modules() {
  const files = [join(WORKER, "index.js")];
  const assets = join(WORKER, "assets");
  if (existsSync(assets)) for (const name of readdirSync(assets)) if (name.endsWith(".js")) files.push(join(assets, name));
  return files.map((path) => ({ type: "ESModule", path }));
}

export async function start({ host = HOST, port, persist, bindings, outboundService, verbose = false }) {
  if (!existsSync(join(WORKER, "index.js"))) throw new Problem("The app hasn't been built. Run: pnpm build");
  const config = JSON.parse(readFileSync(join(WORKER, "wrangler.json"), "utf8"));
  const { convertV4MiniflareOptions, Log, LogLevel, Miniflare } = await import("miniflare");
  const server = new Miniflare({
    ...convertV4MiniflareOptions({
      host,
      port,
      cf: false,
      log: new Log(LogLevel.ERROR),
      handleStructuredLogs: ({ level, message }) => {
        if (verbose) console.error(`[${level}] ${message}`);
      },
      name: config.name,
      modulesRoot: WORKER,
      modules: modules(),
      compatibilityDate: config.compatibility_date,
      compatibilityFlags: config.compatibility_flags,
      bindings,
      ...(outboundService && { outboundService }),
      durableObjects: { HUB: { className: "Hub", useSQLite: true } },
      assets: {
        directory: join(DIST, "client"),
        binding: config.assets.binding,
        routerConfig: { has_user_worker: true, invoke_user_worker_ahead_of_assets: true },
        assetConfig: { not_found_handling: config.assets.not_found_handling },
      },
    }),
    // Without one it's kept in a temporary folder, and gone when it stops.
    resourcePersistencePath: persist,
  });
  await server.ready;
  return server;
}

async function main() {
  const options = readOptions(process.argv.slice(2));
  if (options.help) return console.log(HELP);
  const url = `http://localhost:${options.port}`;
  if (await isTaken(options.port))
    throw new Problem(
      `Port ${options.port} is in use. If the app is already running, open ${url}. Otherwise add --port and another number.`,
    );

  let server;
  if (options.demo) {
    server = await start({ ...options, bindings: { MOCK_GITHUB: "1", TRIAGE_OWNERS: "acme,acme-international" } });
    console.log(`\nGitHub Triage, on made-up data: ${url}`);
  } else {
    let { token, from } = await findToken(options);
    const proxy = BEHIND_PROXY ? await proxied() : undefined;
    let owner = await whoAmI(token, proxy?.fetch ?? fetch);
    if (!owner && from === "env" && CAN_ASK) {
      console.log("\nGitHub didn't accept the token in GH_TOKEN or GITHUB_TOKEN. In a sandbox it can be a stand-in for one.");
      ({ token, from } = await askForToken());
      owner = await whoAmI(token, proxy?.fetch ?? fetch);
    }
    if (!owner) {
      const fix = {
        gh: "Run gh auth login, then try again.",
        asked: "Check that you copied all of it and that it hasn't expired, then try again.",
        env: "Replace GH_TOKEN or GITHUB_TOKEN, then try again.",
      }[from];
      throw new Problem(`GitHub didn't accept the token. ${fix}`);
    }
    const { id, login } = owner;
    const persist = dataDir(id);
    mkdirSync(persist, { recursive: true, mode: 0o700 });
    const bindings = { GITHUB_TOKEN: token, TRIAGE_OWNERS: options.orgs };
    if (process.env.GITHUB_API_URL) bindings.GITHUB_API_URL = process.env.GITHUB_API_URL;
    server = await start({ ...options, persist, bindings, outboundService: proxy?.outboundService });
    console.log(`\nGitHub Triage, as ${login}: ${url}\n${describeToken(token, from)}`);
  }
  console.log(
    options.host === HOST
      ? "Only this computer can open it. Press Ctrl+C to stop.\n"
      : `Listening on ${options.host}: anyone who can reach that port can use your GitHub token. Press Ctrl+C to stop.\n`,
  );
  if (options.open) openBrowser(url);

  const stop = () => void server.dispose().finally(() => process.exit(0));
  process.once("SIGINT", stop).once("SIGTERM", stop);
}

// npx starts it through a link.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof Problem ? `\n${err.message}\n` : err);
    process.exit(1);
  });
}
