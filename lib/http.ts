import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import type { ZodType } from "zod";

export const bad = (status: number, code: string) => NextResponse.json({ error: code }, { status });

/** Blocks writes started by another website. Browsers always send Origin on these requests. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin) return req.headers.get("sec-fetch-site") === "same-origin";
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Only addresses inside this site, so a link to the login page cannot send anyone elsewhere. */
export const safeNext = (s: string | null) => (s?.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/");

/** The address the visitor sees, also behind a proxy. */
export function siteOrigin(req: Request): string {
  const u = new URL(req.url);
  const h = (k: string) => req.headers.get(k);
  return `${h("x-forwarded-proto") ?? u.protocol.slice(0, -1)}://${h("x-forwarded-host") ?? h("host") ?? u.host}`;
}

export async function readJson<T>(req: Request, schema: ZodType<T>, maxBytes = 200_000): Promise<T | null> {
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    const r = schema.safeParse(JSON.parse(text));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

const buckets = new Map<string, { n: number; until: number }>();

/** Fixed window per key, kept in this server's memory. The assistant also has a quota in the database. */
export function allow(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  if (buckets.size > 10_000) for (const [k, b] of buckets) if (b.until < now) buckets.delete(k);
  const b = buckets.get(key);
  if (!b || b.until < now) {
    buckets.set(key, { n: 1, until: now + windowMs });
    return true;
  }
  return ++b.n <= limit;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

export const toId = (s: string) => (/^\d{1,12}$/.test(s) ? Number(s) : null);
