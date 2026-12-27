import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import config from "@/next.config";
import { allow, readJson } from "@/lib/http";

describe("reading a request", () => {
  const send = (body: BodyInit | null, headers = {}) => new Request("http://app.test/", { method: "POST", body, headers, duplex: "half" } as RequestInit);
  const Text = z.object({ a: z.string() });
  it("reads Arabic text split anywhere between two pieces", async () => {
    const bytes = new TextEncoder().encode(JSON.stringify({ a: "نص" }));
    const parts = new ReadableStream({ start: (c) => (c.enqueue(bytes.slice(0, 7)), c.enqueue(bytes.slice(7)), c.close()) });
    expect(await readJson(send(parts), Text)).toEqual({ a: "نص" });
  });
  it("stops at the limit instead of reading everything", async () => {
    let read = 0;
    const endless = new ReadableStream({ pull: (c) => (read++, c.enqueue(new Uint8Array(1000))) });
    expect(await readJson(send(endless), Text, 10_000)).toBeNull();
    expect(read).toBeLessThan(20);
    expect(await readJson(send("{}", { "content-length": "999999999" }), Text)).toBeNull();
    expect(await readJson(send(null), Text)).toBeNull();
  });
});
it("a limit counts the size of each request, and starts again after a minute", () => {
  vi.useFakeTimers();
  expect(allow("a", 10, 6)).toBe(true);
  expect(allow("a", 10, 6)).toBe(false);
  expect(allow("b", 10, 11)).toBe(false);
  vi.advanceTimersByTime(61_000);
  expect(allow("a", 10, 6)).toBe(true);
  vi.useRealTimers();
});
it("every response refuses to be framed or guessed, and the cover stays in the browser's memory", async () => {
  const [all, files] = await config.headers!();
  const h = Object.fromEntries(all.headers.map((x) => [x.key, x.value]));
  expect(h).toMatchObject({ "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Cross-Origin-Opener-Policy": "same-origin" });
  expect(h["Strict-Transport-Security"]).toContain("max-age=63072000");
  expect(files.source).toBe("/kitab.webp");
});
