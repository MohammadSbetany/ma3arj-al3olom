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
  it("can be switched off", async () => {
    vi.stubEnv("CONTENT_CACHE_SECONDS", "0");
    const load = vi.fn(async () => 1);
    await cached("k", load);
    await cached("k", load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
