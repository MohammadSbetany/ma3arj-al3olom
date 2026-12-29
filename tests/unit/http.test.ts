import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import config from "@/next.config";
import { allow, readJson } from "@/lib/http";
import { request } from "../request";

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
describe("headers that a proxy writes", () => {
  const load = async (trustForwarded: boolean) => {
    vi.doMock("@/lib/env", async (real) => ({ ...(await real<object>()), trustForwarded }));
    vi.resetModules();
    return import("@/lib/http");
  };
  const forged = { host: "app.test", origin: "https://evil.example", "x-forwarded-host": "evil.example", "x-forwarded-proto": "https", "x-forwarded-for": "6.6.6.6" };
  it("are not believed where no proxy stands in front: the address, the origin and the limits are the request's own", async () => {
    const http = await load(false);
    const req = new Request("http://app.test/api/reports", { method: "POST", headers: forged });
    expect(http.siteOrigin(req)).toBe("http://app.test");
    expect(http.sameOrigin(req)).toBe(false);
    expect(http.sameOrigin(new Request("http://app.test/", { method: "POST", headers: { ...forged, origin: "http://app.test" } }))).toBe(true);
    request.headers = new Headers(forged);
    expect(await http.clientIp()).toBe("local");
  });
  it("are believed on Vercel, which writes them itself, and only http and https are protocols", async () => {
    const http = await load(true);
    const at = (headers: Record<string, string>) => new Request("http://10.0.0.1:3000/x", { method: "POST", headers: { host: "10.0.0.1:3000", ...headers } });
    expect(http.siteOrigin(at({ "x-forwarded-host": "maarij.example", "x-forwarded-proto": "https" }))).toBe("https://maarij.example");
    for (const proto of ["javascript", "https://evil.example/x?", "ftp", ""]) expect(http.siteOrigin(at({ "x-forwarded-host": "maarij.example", "x-forwarded-proto": proto })), proto).toBe("http://maarij.example");
    expect(http.siteOrigin(at({}))).toBe("http://10.0.0.1:3000");
    expect(http.sameOrigin(at({ "x-forwarded-host": "maarij.example", origin: "https://maarij.example" }))).toBe(true);
    expect(http.sameOrigin(at({ "x-forwarded-host": "maarij.example", origin: "https://evil.example" }))).toBe(false);
    request.headers = new Headers({ "x-forwarded-for": "1.2.3.4, 10.0.0.1" });
    expect(await http.clientIp()).toBe("1.2.3.4");
    request.headers = new Headers();
    expect(await http.clientIp()).toBe("local");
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
  // a little above the longest body the app reads (2,000,000 bytes in app/api/progress/route.ts), far below Next's own 10 MB
  expect(config.experimental?.proxyClientMaxBodySize).toBe(2_100_000);
});
