import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { LOCAL_COOKIE, localCookie, sessionCookie, umamiId } from "@/lib/env";

const dev = process.env.NODE_ENV === "development";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

/** Refreshes the Supabase session and sets a per-request Content-Security-Policy. */
export async function proxy(req: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://i.ytimg.com",
    "font-src 'self'",
    // the browser never talks to Supabase: only this server does
    `connect-src 'self'${umamiId && " https://gateway.umami.is"}${dev ? " ws:" : ""}`,
    // the official YouTube player, and the Internet Archive's official book reader
    "frame-src https://www.youtube-nocookie.com https://www.youtube.com https://archive.org",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  let res = NextResponse.next({ request: { headers } });

  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && key) {
    const safe = sessionCookie(req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol);
    const sb = createServerClient(supabaseUrl, key, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          headers.set("cookie", req.cookies.toString());
          res = NextResponse.next({ request: { headers } });
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, { ...options, ...safe }));
        },
      },
    });
    // renews an expired session; a valid one is checked here without a call to the login server
    await sb.auth.getClaims();
  } else {
    const session = req.cookies.get(LOCAL_COOKIE)?.value;
    // only when a page is opened, so that nothing in the background undoes a logout
    if (session && req.headers.get("sec-fetch-dest") === "document" && req.method === "GET") res.cookies.set(LOCAL_COOKIE, session, localCookie);
  }
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|icon-192.png|icon-512.png|manifest.webmanifest|kitab.webp).*)"] };
