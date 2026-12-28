"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUser, isAdmin } from "@/lib/auth";
import { asService } from "@/lib/db";
import { hasSupabase, LOCAL_COOKIE } from "@/lib/env";
import { clean, toId } from "@/lib/http";
import { m } from "@/lib/i18n";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase";

const str = (f: FormData, k: string) => clean(String(f.get(k) ?? "")).trim();

export async function signOut() {
  if (hasSupabase) await (await supabaseServer()).auth.signOut();
  (await cookies()).delete(LOCAL_COOKIE);
  redirect("/");
}

export async function saveName(f: FormData) {
  const user = await getUser();
  const name = str(f, "name").slice(0, 60);
  if (!user || name.length < 2) return;
  await asService((q) => q("update profiles set display_name = $2 where user_id = $1", [user.id, name]));
  revalidatePath("/", "layout");
}

/** The owner has dealt with a report: it leaves the bar and stays in the database. */
export async function closeReport(f: FormData) {
  const id = toId(str(f, "id"));
  if (!id || !(await isAdmin())) return;
  await asService((q) => q("update reports set resolved_at = now() where id = $1 and resolved_at is null", [id]));
  revalidatePath("/", "layout");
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
