type Request = { headers: Headers; cookies: Map<string, string> };
type Router = { pathname: string; calls: string[]; push(to: string): void; back(): void; refresh(): void };
const calls: string[] = [];
const g = globalThis as unknown as { __request?: Request; __router?: Router };

/** The visitor's request and the page's router, as the tests want them to be. Shared even after modules are reloaded. */
export const request = (g.__request ??= { headers: new Headers(), cookies: new Map() });
export const router = (g.__router ??= {
  pathname: "/", calls, push: (to) => void calls.push(`push ${to}`), back: () => void calls.push("back"), refresh: () => void calls.push("refresh"),
});
