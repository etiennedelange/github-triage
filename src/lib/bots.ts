/** What a commenting bot does, which picks its icon. */
export type BotKind = "ai" | "security" | "dependencies" | "deploy" | "coverage" | "ci" | "other";

/** By login without "[bot]"; the first match wins, so specific names come before general ones. */
const KINDS: [RegExp, BotKind][] = [
  [/^(claude|copilot|coderabbit|gemini-code-assist|cursor|chatgpt|codex|greptile|sourcery|qodo|devin)/, "ai"],
  [/^(socket-security|snyk|github-advanced-security|gitguardian|semgrep|mend|aikido|sonar)/, "security"],
  [/^(dependabot|renovate|changeset|pkg-pr-new|release-please)/, "dependencies"],
  [/^(cloudflare|vercel|netlify|railway|render|firebase|azure-static)/, "deploy"],
  [/^(codecov|coveralls|codspeed)/, "coverage"],
  [/^github-actions/, "ci"],
];

export function botKind(author: string): BotKind {
  const login = author.toLowerCase().replace(/\[bot\]$/, "");
  return KINDS.find(([name]) => name.test(login))?.[1] ?? "other";
}
