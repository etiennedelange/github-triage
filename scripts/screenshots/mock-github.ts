// A tiny fake GitHub API on a port: the demo's handlers (src/demo/github.ts), served over HTTP. The screenshot Worker points GITHUB_API_URL here, and ANTHROPIC_API_URL too: a
// fake Claude that gives canned garden answers, so nothing here calls the real API.

import { createServer, type Server } from "node:http";

import { claude, graphql, rest } from "../../src/demo/github.ts";

export function startMockGitHub(port: number): Promise<Server> {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://mock");
    const send = (status: number, body: unknown, type = "application/json") => {
      res.writeHead(status, { "Content-Type": type });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    if (req.method === "POST" && url.pathname === "/graphql") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => send(200, { data: graphql((JSON.parse(raw) as { query: string }).query) }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v1/messages") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => send(200, claude(JSON.parse(raw))));
      return;
    }
    const { status, body } = rest(url.pathname, req.method);
    send(status, body);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}
