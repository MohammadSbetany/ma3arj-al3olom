import { vi } from "vitest";

// each test sees its own changes at once; tests/unit/cache.test.ts switches the shared copy on
process.env.CONTENT_CACHE_SECONDS = "0";

// Next.js supplies these only inside a running server or page
vi.mock("next/headers", async () => {
  const { request } = await import("./request");
  return {
    headers: async () => request.headers,
    cookies: async () => ({
      get: (name: string) => (request.cookies.has(name) ? { name, value: request.cookies.get(name)! } : undefined),
      getAll: () => [...request.cookies].map(([name, value]) => ({ name, value })),
      // the options are passed on too, for a test that watches them; the map itself ignores them
      set: (name: string, value: string, options?: object) => void Reflect.apply(request.cookies.set, request.cookies, [name, value, options]),
      delete: (name: string) => void request.cookies.delete(name),
    }),
  };
});
// work left for after the answer runs at once
vi.mock("next/server", async (load) => ({ ...(await load<object>()), after: (f: () => unknown) => void f() }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", async () => {
  const { router } = await import("./request");
  const stop = (digest: string) => {
    throw new Error(digest);
  };
  return {
    redirect: (to: string) => stop(`REDIRECT ${to}`),
    notFound: () => stop("NOT_FOUND"),
    useRouter: () => router,
    usePathname: () => router.pathname,
  };
});

if (typeof window !== "undefined") {
  // jsdom has no layout, so it leaves these out
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  Element.prototype.hasPointerCapture = () => false;
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
