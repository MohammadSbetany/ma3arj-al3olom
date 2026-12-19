"use server";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUser, LOCAL_COOKIE, localSignIn } from "@/lib/auth";
import { asService, asVisitor } from "@/lib/db";
import { hasSupabase, isLocalMode } from "@/lib/env";
import { m } from "@/lib/i18n";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const safeNext = (s: string) => (s.startsWith("/") && !s.startsWith("//") && !s.startsWith("/\\") ? s : "/dashboard");

async function origin() {
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;
}

export async function signInLocal(f: FormData) {
  const name = str(f, "name");
  if (!isLocalMode || name.length < 2) redirect("/login?failed=1");
  const id = await localSignIn(name);
  (await cookies()).set(LOCAL_COOKIE, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
  redirect(safeNext(str(f, "next")));
}

export async function signInEmail(f: FormData) {
  if (!hasSupabase) redirect("/login?failed=1");
  const { error } = await (await supabaseServer()).auth.signInWithOtp({
    email: str(f, "email"), options: { emailRedirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(safeNext(str(f, "next")))}` },
  });
  redirect(error ? "/login?failed=1" : "/login?sent=1");
}

export async function signInGoogle(f: FormData) {
  if (!hasSupabase) redirect("/login?failed=1");
  const { data, error } = await (await supabaseServer()).auth.signInWithOAuth({
    provider: "google", options: { redirectTo: `${await origin()}/auth/callback?next=${encodeURIComponent(safeNext(str(f, "next")))}` },
  });
  redirect(error || !data.url ? "/login?failed=1" : data.url);
}

export async function signOut() {
  if (hasSupabase) await (await supabaseServer()).auth.signOut();
  (await cookies()).delete(LOCAL_COOKIE);
  redirect("/");
}

export async function saveName(f: FormData) {
  const user = await getUser();
  if (!user) return;
  await asService((q) => q("update profiles set display_name = $2 where user_id = $1", [user.id, str(f, "name").slice(0, 60) || null]));
  revalidatePath("/", "layout");
}

export async function setGoal(f: FormData) {
  const user = await getUser();
  const n = Math.floor(Number(f.get("minutes")));
  if (!user || !Number.isFinite(n) || n < 0 || n > 5000) return;
  await asVisitor(user.id, (q) => q("update enrollments set weekly_minutes = $2 where science_id = $1", [Number(f.get("science")), n || null]));
  revalidatePath("/dashboard");
}

/** Removes the account; every learner row goes with it through the database's cascades. */
export async function deleteAccount(f: FormData) {
  const user = await getUser();
  if (!user) redirect("/login");
  if (str(f, "confirm") !== m.account.deleteWord) redirect("/account");
  if (hasSupabase) {
    const { error } = await supabaseAdmin().auth.admin.deleteUser(user.id);
    if (error) throw new Error("account deletion failed");
    await (await supabaseServer()).auth.signOut();
  } else await asService((q) => q("delete from auth.users where id = $1", [user.id]));
  (await cookies()).delete(LOCAL_COOKIE);
  redirect("/");
}
