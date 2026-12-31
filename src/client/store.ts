// A value shared across components, outside React, optionally kept in localStorage.

import { useSyncExternalStore } from "react";

/** `useValue`, not `use`: the React Compiler only treats `use…` names with a capital after them as hooks. */
export type Store<T> = { get: () => T; set: (next: T | ((now: T) => T)) => void; useValue: () => T };

export function createStore<T>(initial: T, saved?: { key: string; parse: (raw: unknown) => T }): Store<T> {
  const read = (): T => {
    if (!saved) return initial;
    try {
      const raw = localStorage.getItem(saved.key);
      return raw === null ? initial : saved.parse(JSON.parse(raw));
    } catch {
      return initial; // private mode, or something unreadable
    }
  };
  let value = read();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  // Another tab changed it.
  if (saved)
    window.addEventListener("storage", (e) => {
      if (e.key !== saved.key && e.key !== null) return;
      value = read();
      emit();
    });
  const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
  const get = () => value;
  return {
    get,
    set: (next) => {
      value = typeof next === "function" ? (next as (now: T) => T)(value) : next;
      try {
        if (saved) localStorage.setItem(saved.key, JSON.stringify(value));
      } catch {
        // It just won't persist.
      }
      emit();
    },
    useValue: () => useSyncExternalStore(subscribe, get, () => initial),
  };
}
