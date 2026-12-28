import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { localAccount } from "@/lib/auth";
import { hasSupabase, LOCAL_COOKIE, localCookie } from "@/lib/env";
import { finishGoogle } from "@/lib/google";
import { safeNext, siteOrigin } from "@/lib/http";
import { supabaseServer } from "@/lib/supabase";

/** Where Google returns. A first login makes the account; the layout then asks for a name. */
export async function GET(req: Request) {
  const site = siteOrigin(req);
  const p = new URL(req.url).searchParams;
  const code = p.get("code");
  const to = hasSupabase ? await online(code, p.get("next")) : await local(code, p.get("state"), `${site}/auth/callback`);
  return NextResponse.redirect(new URL(to ?? "/login?failed=1", site));
}

async function online(code: string | null, next: string | null) {
  if (!code) return null;
  const { error } = await (await supabaseServer()).auth.exchangeCodeForSession(code);
  return error ? null : safeNext(next);
}

function parts(cookie: string): string[] {
  try {
    const v: unknown = JSON.parse(cookie);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

async function local(code: string | null, given: string | null, redirectUri: string) {
  const jar = await cookies();
  const kept = jar.get("maarij_google")?.value;
  jar.delete("maarij_google");
  if (!code || !kept) return null;
  const [state, verifier, next] = parts(kept);
  if (!state || given !== state) return null;
  const email = await finishGoogle(code, verifier, redirectUri);
  if (!email) return null;
  jar.set(LOCAL_COOKIE, await localAccount(email), localCookie);
  return safeNext(next);
}
