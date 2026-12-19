import { applyActor, type Actor, type Query } from "@/lib/db";
import { openLocal } from "@/lib/db/local";

export type Db = Awaited<ReturnType<typeof openLocal>>;
export const as = <T>(db: Db, actor: Actor, fn: (q: Query) => Promise<T>) =>
  db.tx(async (q) => {
    await applyActor(q, actor);
    return fn(q);
  });
export const service = <T>(db: Db, fn: (q: Query) => Promise<T>) => db.tx(fn);
export async function newUser(db: Db, email: string): Promise<string> {
  return service(db, async (q) => (await q<{ id: string }>("insert into auth.users (email) values ($1) returning id", [email]))[0].id);
}
