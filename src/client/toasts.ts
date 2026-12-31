import { createStore } from "./store";

export type Toast = {
  id: number;
  tone: "ok" | "error";
  text: string;
  /** Where to finish the job by hand. */
  href?: string;
  undo?: () => void;
};

const toasts = createStore<Toast[]>([]);
export const useToasts = toasts.useValue;
let last = 0;

export const dismissToast = (id: number) => toasts.set((all) => all.filter((t) => t.id !== id));

/** Errors stay until you close them; good news leaves by itself. */
export function toast(t: Omit<Toast, "id">) {
  const id = ++last;
  toasts.set((all) => [...all.slice(-3), { ...t, id }]);
  if (t.tone === "ok") setTimeout(() => dismissToast(id), t.undo ? 8_000 : 5_000);
}
