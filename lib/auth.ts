import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { asService, asVisitor } from "./db";
import { hasSupabase, isLocalMode } from "./env";
import { supabaseServer } from "./supabase";

export type User = { id: string; name: string | null };
export const LOCAL_COOKIE = "maarij_local_user";

async function userId(): Promise<string | null> {
  if (hasSupabase) {
    const { data } = await (await supabaseServer()).auth.getUser();
    return data.user?.id ?? null;
  }
  if (!isLocalMode) return null;
  const v = (await cookies()).get(LOCAL_COOKIE)?.value ?? "";
  return /^[0-9a-f-]{36}$/.test(v) ? v : null;
}

export const getUser = cache(async (): Promise<User | null> => {
  const id = await userId();
  if (!id) return null;
  const [p] = await asVisitor(id, (q) =>
    q<{ display_name: string | null }>("select display_name from profiles where user_id = $1", [id]),
  );
  return p ? { id, name: p.display_name } : null;
});

/** Local mode only: a named user without a password, on the owner's own computer. */
export async function localSignIn(name: string): Promise<string> {
  if (!isLocalMode) throw new Error("local sign-in is disabled");
  return asService(async (q) => {
    const key = name.trim().toLowerCase().replace(/[@\s]+/g, "-").slice(0, 60);
    const email = `${key}@local`;
    const [u] = await q<{ id: string }>(
      "insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id", [email]);
    // a new profile is named after the email; keep a name the learner chose later
    await q("update profiles set display_name = $2 where user_id = $1 and coalesce(display_name, '') in ('', $3)", [u.id, name.trim().slice(0, 60), key]);
    return u.id;
  });
}
