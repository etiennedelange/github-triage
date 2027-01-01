// The read-only token the app recommends: GitHub's form, filled in. Also used by the landing page.

/** GitHub's own names: https://docs.github.com/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens */
const READS = [
  "actions",
  "contents",
  "issues",
  "pull_requests",
  "statuses",
  "vulnerability_alerts",
  "security_events",
  "secret_scanning_alerts",
  "followers",
];

export const TOKEN_URL = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams([
  ["name", "GitHub Triage (read-only)"],
  ["description", "Lets GitHub Triage on my computer read my repos, and change nothing."],
  ["expires_in", "90"],
  ...READS.map((name) => [name, "read"]),
])}`;
