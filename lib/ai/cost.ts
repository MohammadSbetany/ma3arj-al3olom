import type { Usage } from "./types";

/** US dollars per million tokens, checked on 2026-12-19 at platform.claude.com. Recheck before launch. */
const PRICE: Record<string, [number, number]> = { "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5] };
const SEARCH = 0.01;

/** An unknown model is billed at the highest known price, so the budget errs on the safe side. */
export function costUsd(us: Usage[]): number {
  return us.reduce((s, u) => {
    const [i, o] = PRICE[u.model] ?? [2, 10];
    return s + (u.input * i + u.output * o) / 1e6 + u.searches * SEARCH;
  }, 0);
}
