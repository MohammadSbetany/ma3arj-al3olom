import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { trustForwarded } from "./env";

export const bad = (status: number, code: string) => NextResponse.json({ error: code }, { status });

/** A header that the host's proxy writes. Where there is no such proxy a visitor could write it, so it is not read (trustForwarded in lib/env.ts). */
const forwarded = (h: Headers, name: "for" | "host" | "proto") => (trustForwarded ? h.get(`x-forwarded-${name}`)?.split(",")[0].trim() || null : null);

/** Blocks writes started by another website. Browsers always send Origin on these requests. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = forwarded(req.headers, "host") ?? req.headers.get("host");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Only addresses inside this site, so a link to the login page cannot send anyone elsewhere.
 * Read the way a browser reads it: a browser drops tabs and line ends, takes a backslash for "/" and removes "/.", and any of these can leave "//another.site".
 */
export function safeNext(s: string | null): string {
  if (!s?.startsWith("/")) return "/";
  try {
    const u = new URL(s, "http://x");
    const to = u.pathname + u.search + u.hash;
    return u.origin === "http://x" && !to.startsWith("//") ? to : "/";
  } catch {
    return "/";
  }
}

/** A redirect for one person, once: it may carry a cookie, so no browser and no cache on the way may keep it. */
export function redirectOnce(to: string | URL): NextResponse {
  const r = NextResponse.redirect(to);
  r.headers.set("cache-control", "no-store");
  return r;
}

/** The address the visitor sees, also behind a proxy. */
export function siteOrigin(req: Request): string {
  const u = new URL(req.url);
  const proto = forwarded(req.headers, "proto");
  return `${proto === "http" || proto === "https" ? proto : u.protocol.slice(0, -1)}://${forwarded(req.headers, "host") ?? req.headers.get("host") ?? u.host}`;
}

/** Stops reading as soon as the body is too long, so a huge one never fills the server's memory. */
export async function readJson<T>(req: Request, schema: ZodType<T>, maxBytes = 200_000): Promise<T | null> {
  if (!req.body || Number(req.headers.get("content-length")) > maxBytes) return null;
  try {
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of req.body as unknown as AsyncIterable<Uint8Array>) {
      if ((size += part.length) > maxBytes) return null;
      parts.push(part);
    }
    const r = schema.safeParse(JSON.parse(Buffer.concat(parts).toString("utf8")));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

// kept beside the server's other memory (lib/cache.ts), where the tests can empty it
const buckets = ((globalThis as unknown as { __maarijLimits?: Map<string, { n: number; until: number }> }).__maarijLimits ??= new Map());

/** Fixed window per key, kept in this server's memory. Limits per address are high because a whole mosque or university can share one. */
export function allow(key: string, limit: number, cost = 1, windowMs = 60_000): boolean {
  const now = Date.now();
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.until < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.until < now) {
    buckets.set(key, { n: cost, until: now + windowMs });
    return cost <= limit;
  }
  return (b.n += cost) <= limit;
}

/** The visitor's address as Vercel gives it. Anywhere else there is no address to believe, and everybody shares one limit. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return forwarded(h, "for") ?? "local";
}

/** Text from a visitor without the zero byte, which Postgres refuses. */
export const clean = (s: string) => s.replaceAll("\0", "");

export const toId = (s: string) => (/^\d{1,12}$/.test(s) ? Number(s) : null);
