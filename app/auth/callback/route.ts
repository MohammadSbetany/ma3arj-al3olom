import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { localAccount } from "@/lib/auth";
import { hasGoogle, hasSupabase, LOCAL_COOKIE, localCookie } from "@/lib/env";
import { finishGoogle } from "@/lib/google";
import { safeNext, siteOrigin } from "@/lib/http";
import { supabaseServer } from "@/lib/supabase";

/** Where Google returns. A first login makes the account; the layout then asks for a name. */
export async function GET(req: Request) {
  const site = siteOrigin(req);
  const p = new URL(req.url).searchParams;
  const code = p.get("code");
  const to = hasSupabase && !hasGoogle ? await throughSupabase(code, p.get("next")) : await own(code, p.get("state"), `${site}/auth/callback`);
  return NextResponse.redirect(new URL(to ?? "/login?failed=1", site));
}

async function throughSupabase(code: string | null, next: string | null) {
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

async function own(code: string | null, given: string | null, redirectUri: string) {
  const jar = await cookies();
  const kept = jar.get("maarij_google")?.value;
  jar.delete("maarij_google");
  if (!code || !kept) return null;
  const [state, verifier, next] = parts(kept);
  if (!state || given !== state) return null;
  const google = await finishGoogle(code, verifier, redirectUri);
  if (!google) return null;
  if (hasSupabase) {
    // Supabase checks Google's signature itself and finds the same account as before, by the learner's Google id
    const { error } = await (await supabaseServer()).auth.signInWithIdToken({ provider: "google", token: google.token, access_token: google.access });
    if (error) return null;
  } else jar.set(LOCAL_COOKIE, await localAccount(google.email), localCookie);
  return safeNext(next);
}
