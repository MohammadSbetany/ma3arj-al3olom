import { beforeEach, describe, expect, it, vi } from "vitest";
import { cached } from "@/lib/cache";

const all = () => (globalThis as unknown as { __maarijCache?: Map<string, unknown> }).__maarijCache;
beforeEach(() => {
  vi.stubEnv("CONTENT_CACHE_SECONDS", "60");
  all()?.clear();
});

describe("content kept in memory", () => {
  it("asks once for many visitors at the same moment, and again after a minute", async () => {
    vi.useFakeTimers();
    const load = vi.fn(async () => ({ a: 1 }));
    const got = await Promise.all(Array.from({ length: 1000 }, () => cached("k", load)));
    expect(new Set(got).size).toBe(1);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(59_000);
    await cached("k", load);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    await cached("k", load);
    expect(load).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
  it("forgets failures and pages that do not exist", async () => {
    await expect(cached("x", () => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(await cached("x", async () => null)).toBeNull();
    expect(await cached("x", async () => "up")).toBe("up");
  });
  it("never grows without end, and drops the least used first", async () => {
    await cached("first", async () => 1);
    for (let i = 0; i < 1500; i++) {
      await cached(`s${i}`, async () => i);
      await cached("first", async () => 2);
    }
    expect(all()!.size).toBe(1000);
    expect(await cached("first", async () => 2)).toBe(1);
  });
  it("any number of different searches leaves the content where it is", async () => {
    vi.doMock("@/lib/db", () => ({ asVisitor: async () => ({ sciences: [], resources: [], lessons: [] }), asService: async () => [] }));
    const { searchAll } = await import("@/lib/search");
    const pages = Array.from({ length: 900 }, (_, i) => `science:${i}`);
    const load = vi.fn(async () => "content");
    for (const k of pages) await cached(k, load);
    for (let i = 0; i < 1100; i++) await searchAll(`كلمة ${i}`);
    for (const k of pages) await cached(k, load);
    expect(load).toHaveBeenCalledTimes(900);
    // the searches themselves are kept too, a few of them
    expect((globalThis as unknown as { __maarijSearches?: Map<string, unknown> }).__maarijSearches!.size).toBe(200);
    const again = vi.fn(async () => null);
    await cached("search:كلمة 1099", again, "searches");
    expect(again).not.toHaveBeenCalled();
    vi.doUnmock("@/lib/db");
  });
  it("can be switched off", async () => {
    vi.stubEnv("CONTENT_CACHE_SECONDS", "0");
    const load = vi.fn(async () => 1);
    await cached("k", load);
    await cached("k", load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
