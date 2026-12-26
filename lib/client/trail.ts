"use client";
/** The pages of this app visited in this tab, oldest first, so that "back" works the same in every browser. */
const KEY = "maarij.trail";
const listeners = new Set<() => void>();
let trail: string[] | null = null;
let popped = false;

function load(): string[] {
  try {
    // arriving from another site starts a new trail; reloading or coming back keeps it
    const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    const inside = document.referrer !== "" && new URL(document.referrer).origin === location.origin;
    if (nav?.type === "navigate" && !inside) return [];
    const v: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Records the page now shown. Called whenever the address changes. */
export function visit(path: string) {
  const before = (trail ??= load());
  const back = popped ? before.lastIndexOf(path, before.length - 2) : -1;
  popped = false;
  // after a reload the page is already the last one
  if (before.at(-1) !== path) trail = (back >= 0 ? before.slice(0, back + 1) : [...before, path]).slice(-50);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(trail));
  } catch {}
  listeners.forEach((l) => l());
}
export const canGoBack = () => (trail?.length ?? 0) > 1;

export function subscribe(l: () => void) {
  // links inside a page fire this too, so only a changed page counts
  const pop = () => void (popped = location.pathname !== trail?.at(-1));
  listeners.add(l);
  window.addEventListener("popstate", pop);
  return () => {
    listeners.delete(l);
    window.removeEventListener("popstate", pop);
  };
}
