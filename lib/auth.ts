import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { asService, asVisitor } from "./db";
import { hasSupabase, isLocalMode, LOCAL_COOKIE } from "./env";
import { supabaseServer } from "./supabase";

/** A new account has no name until the learner writes one. */
export type User = { id: string; name: string | null };

async function userId(): Promise<string | null> {
  if (hasSupabase) {
    // checks the signature here instead of asking the login server at every page; a deleted account has no profile row
    const { data } = await (await supabaseServer()).auth.getClaims();
    return data?.claims.sub ?? null;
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

/** Local mode only: the account of an address that Google has confirmed, made at the first login. */
export async function localAccount(email: string): Promise<string> {
  if (!isLocalMode) throw new Error("local sign-in is disabled");
  const [u] = await asService((q) => q<{ id: string }>(
    "insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id", [email.toLowerCase()]));
  return u.id;
}
