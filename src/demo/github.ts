// The demo's GitHub and Claude: fake APIs answered from fixtures.ts, for preview deploys (DEMO=1)
// and the screenshot harness. Nothing here reaches the real GitHub or Anthropic.
// Workers code: no DOM, no Node.

import type { EdgeEnv } from "@/edge/env";

import { activity, alerts as allAlerts, branches, inbox, rateLimit, userRepos, VIEWER } from "./fixtures.ts";

export function graphql(query: string): unknown {
  if (query.includes("query Inbox")) return inbox();
  if (query.includes("refPrefix")) return branches();
  if (query.includes("stargazers")) return activity();
  if (/viewer\s*{\s*login\s*}/.test(query)) return { viewer: { login: VIEWER } };
  // Anything else (the live catch-up search, team lookups): nothing new.
  const aliases = [...query.matchAll(/(\w+):\s*search\(/g)].map((m) => m[1]);
  if (aliases.length) return Object.fromEntries(aliases.map((a) => [a, { nodes: [] }]));
  return { viewer: { organizations: { nodes: [] } } };
}

/** Fix with Claude: acme/storefront runs the Claude Action; acme/api has CI only. */
const WORKFLOWS: Record<string, Record<string, string>> = {
  "acme/storefront": {
    "ci.yml": "steps:\n  - uses: actions/checkout@v4\n",
    "claude.yml": "steps:\n  - uses: anthropics/claude-code-action@v1\n",
  },
  "acme/api": { "ci.yml": "steps:\n  - uses: actions/checkout@v4\n" },
};

export function rest(path: string, method = "GET"): { status: number; body: unknown } {
  const comment = path.match(/^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/);
  if (comment && method === "POST")
    return { status: 201, body: { html_url: `https://github.com/${comment[1]}/issues/${comment[2]}#issuecomment-1` } };
  const wf = path.match(/^\/repos\/([^/]+\/[^/]+)\/contents\/\.github\/workflows(?:\/(.+))?$/);
  if (wf) {
    const files = WORKFLOWS[wf[1]];
    if (!files) return { status: 404, body: { message: "Not Found" } };
    if (!wf[2]) return { status: 200, body: Object.keys(files).map((name) => ({ name, path: `.github/workflows/${name}`, type: "file" })) };
    const text = files[wf[2]];
    return text ? { status: 200, body: { content: btoa(text), encoding: "base64" } } : { status: 404, body: { message: "Not Found" } };
  }
  if (path === "/rate_limit") return { status: 200, body: rateLimit() };
  if (path === "/user/repos") return { status: 200, body: userRepos() };
  const m = path.match(/^\/repos\/([^/]+\/[^/]+)\/(dependabot|code-scanning|secret-scanning)\/alerts$/);
  if (m) {
    const alerts = allAlerts()[m[1]]?.[m[2] as "dependabot"];
    return alerts ? { status: 200, body: alerts } : { status: 404, body: { message: "Not Found" } };
  }
  // What Claude in the garden reads.
  const repo = path.match(/^\/repos\/([^/]+)\/([^/]+)$/);
  if (repo)
    return {
      status: 200,
      body: { full_name: `${repo[1]}/${repo[2]}`, description: `The ${repo[2]} project`, language: "TypeScript", topics: [] },
    };
  const readme = path.match(/^\/repos\/([^/]+\/[^/]+)\/readme$/);
  if (readme)
    return { status: 200, body: { sha: "readme-1", encoding: "base64", content: btoa(`# ${readme[1]}\n\nA fictional project.`) } };
  const pull = path.match(/^\/repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/);
  if (pull) return { status: 200, body: { head: { sha: `head-${pull[1]}` } } };
  if (/\/commits\/[^/]+\/check-runs$/.test(path))
    return {
      status: 200,
      body: {
        check_runs: [
          {
            id: 1,
            name: "test",
            conclusion: "failure",
            app: { slug: "ci" },
            output: { title: "2 tests failed", summary: "checkout.test.ts: saved card is not reused" },
          },
        ],
      },
    };
  if (/^\/repos\/[^/]+\/[^/]+\/labels$/.test(path))
    return { status: 200, body: [{ name: "bug" }, { name: "docs" }, { name: "good first issue" }] };
  return { status: 404, body: { message: `Not mocked: ${path}` } };
}

const SPECIES: Record<string, [string, string]> = {
  storefront: ["sunflower", "busy, and always facing the customer"],
  api: ["bamboo", "fast-growing and load-bearing"],
  "design-system": ["tulip", "neat rows, careful colours"],
  parser: ["fern", "old, steady, many small parts"],
  dotfiles: ["succulent", "needs almost no watering"],
};

/** The fake Claude: picks the canned answer by what the question asks for. */
export function claude(body: { model: string; system: string; messages: { content: string }[] }): unknown {
  const prompt = body.messages[0]?.content ?? "";
  const answer = prompt.includes("failing job")
    ? { line: "test: checkout.test.ts expects the saved card to be reused" }
    : prompt.includes('"date"')
      ? { note: "Two critical alerts came in overnight, on api and storefront: start there. Then the failing checkout tests on #88." }
      : prompt.includes("README")
        ? (([species, detail]) => ({ species, detail }))(
            SPECIES[prompt.match(/repo: [^/\n]+\/(\S+)/)?.[1] ?? ""] ?? ["fern", "a quiet corner"],
          )
        : { kind: "label", label: "bug", duplicateOf: null, why: "describes a crash" };
  return {
    id: "msg_mock",
    type: "message",
    role: "assistant",
    model: body.model,
    content: [{ type: "text", text: JSON.stringify(answer) }],
    stop_reason: "end_turn",
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
}

/** The fake APIs as one fetch handler: GitHub's GraphQL and REST, and Claude's messages. */
export async function demoApi(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const json = (status: number, body: unknown) => Response.json(body, { status });
  if (req.method === "POST" && url.pathname === "/graphql") {
    return json(200, { data: graphql(((await req.json()) as { query: string }).query) });
  }
  if (req.method === "POST" && url.pathname === "/v1/messages") {
    return json(200, claude((await req.json()) as Parameters<typeof claude>[0]));
  }
  const { status, body } = rest(url.pathname, req.method);
  return json(status, body);
}

/** Where the demo's fake APIs live. `.invalid` never resolves, so nothing can leave by mistake. */
export const DEMO_API = "https://demo-api.invalid";

export const isDemo = (env: { DEMO?: string }) => env.DEMO === "1";

/**
 * The demo's environment: no sign-in, a fake token and key, and both APIs pointed at the fake.
 * Real secrets set on the Worker are dropped, so a preview can never use them.
 */
export function demoEnv<E extends EdgeEnv>(env: E): E {
  if (!isDemo(env)) return env;
  installDemoFetch();
  return {
    ...env,
    GITHUB_CLIENT_ID: "",
    GITHUB_CLIENT_SECRET: "",
    GITHUB_WEBHOOK_SECRET: "",
    SESSION_SECRET: "",
    GITHUB_TOKEN: "demo-token",
    GITHUB_API_URL: DEMO_API,
    TRIAGE_OWNERS: "acme",
    ALLOWED_LOGINS: "",
    ANTHROPIC_API_KEY: "demo-key",
    ANTHROPIC_API_URL: DEMO_API,
    GARDEN_TEND_BUDGET: "50",
  };
}

let installed = false;
/** Routes the fake APIs' host to `demoApi`, and refuses every other outbound request. */
function installDemoFetch() {
  if (installed) return;
  installed = true;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    if (new URL(req.url).origin === DEMO_API) return demoApi(req);
    throw new Error(`demo: no requests leave the demo (${new URL(req.url).host})`);
  };
}
