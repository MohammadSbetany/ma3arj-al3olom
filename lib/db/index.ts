import "server-only";
import { assertConfigured, isLocalMode } from "@/lib/env";

export type Row = Record<string, unknown>;
export type Query = <T = Row>(text: string, params?: unknown[]) => Promise<T[]>;

/** Who the database should believe is asking. Row policies apply to everyone except `service`. */
export type Actor = { role: "anon" } | { role: "user"; id: string } | { role: "service" };

type Driver = { tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>; close: () => Promise<void> };

const store = globalThis as unknown as { __maarijDb?: Promise<Driver> };

async function connect(): Promise<Driver> {
  assertConfigured();
  if (isLocalMode) return (await import("./local")).openLocal();
  return (await import("./remote")).openRemote();
}

function driver(): Promise<Driver> {
  return (store.__maarijDb ??= connect().catch((e) => {
    store.__maarijDb = undefined;
    throw e;
  }));
}

export async function withActor<T>(actor: Actor, fn: (q: Query) => Promise<T>): Promise<T> {
  const d = await driver();
  return d.tx(async (q) => {
    await applyActor(q, actor);
    return fn(q);
  });
}

export async function applyActor(q: Query, actor: Actor) {
  if (actor.role === "service") return;
  const claims = actor.role === "user" ? { sub: actor.id, role: "authenticated" } : { role: "anon" };
  await q("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  await q(actor.role === "user" ? "set local role authenticated" : "set local role anon");
}

/** Server-only work that bypasses row policies. Never use it to build a public catalogue page. */
export const asService = <T>(fn: (q: Query) => Promise<T>) => withActor({ role: "service" }, fn);

/** The visitor's own view: their rows, plus published content of enabled schools. */
export const asVisitor = <T>(userId: string | null, fn: (q: Query) => Promise<T>) =>
  withActor(userId ? { role: "user", id: userId } : { role: "anon" }, fn);
