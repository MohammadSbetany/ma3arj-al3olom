import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { canLogin, hasGoogle, hasSupabase } from "@/lib/env";
import { startGoogle } from "@/lib/google";
import { safeNext, siteOrigin } from "@/lib/http";
import { supabaseServer } from "@/lib/supabase";

/** The login button: sends the learner to Google, which returns to /auth/callback. */
export async function GET(req: Request) {
  const site = siteOrigin(req);
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  const failed = () => NextResponse.redirect(new URL("/login?failed=1", site));
  if (!canLogin) return failed();
  if (hasSupabase && !hasGoogle) {
    const { data, error } = await (await supabaseServer()).auth.signInWithOAuth({
      provider: "google", options: { redirectTo: `${site}/auth/callback?next=${encodeURIComponent(next)}` },
    });
    return error || !data.url ? failed() : NextResponse.redirect(data.url);
  }
  const { url, state, verifier } = startGoogle(`${site}/auth/callback`);
  (await cookies()).set("maarij_google", JSON.stringify([state, verifier, next]), { httpOnly: true, secure: site.startsWith("https:"), sameSite: "lax", path: "/", maxAge: 600 });
  return NextResponse.redirect(url);
}
