import type { Failure } from "@/lib/github/result";

/** A list that has its own request: what it holds, or why it can't say yet. */
export type Loaded<T> = { state: "pending" } | { state: "ok"; data: T } | { state: "failed"; error: Failure; retry: () => void };

type Query<T> = {
  data?: { ok: true; data: T } | { ok: false; error: Failure };
  isError: boolean;
  error: Error | null;
  refetch: () => unknown;
};

export function loaded<T>(q: Query<T>): Loaded<T> {
  const retry = () => void q.refetch();
  if (q.data?.ok) return { state: "ok", data: q.data.data };
  if (q.data) return { state: "failed", error: q.data.error, retry };
  if (q.isError) return { state: "failed", error: { kind: "unexpected", message: q.error?.message ?? "Request failed" }, retry };
  return { state: "pending" };
}
