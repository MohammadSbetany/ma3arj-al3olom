import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import type { Query } from "./index";

const sqlDir = join(process.cwd(), "supabase");

/** Opens (and on first run creates) the built-in development database. Pass null for an in-memory one. */
export async function openLocal(dir: string | null = process.env.LOCAL_DB_DIR || join(process.cwd(), ".data", "db"), seed = true) {
  if (dir) mkdirSync(dir, { recursive: true });
  const db = new PGlite({ dataDir: dir ?? undefined, extensions: { vector, pg_trgm } });
  await db.waitReady;
  await prepare(db, seed);
  return {
    db,
    tx: <T>(fn: (q: Query) => Promise<T>): Promise<T> =>
      db.transaction((t: Transaction) =>
        fn(async (text, params) => (await t.query(text, params as unknown[])).rows as never),
      ),
    close: () => db.close(),
  };
}

async function prepare(db: PGlite, seed: boolean) {
  await db.exec("create table if not exists _local (name text primary key, hash text not null)");
  const done = new Map(
    (await db.query<{ name: string; hash: string }>("select * from _local")).rows.map((r) => [r.name, r.hash]),
  );
  const files = [
    "local/auth_shim.sql",
    ...readdirSync(join(sqlDir, "migrations")).filter((f) => f.endsWith(".sql")).sort().map((f) => `migrations/${f}`),
  ];
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(sqlDir, f), "utf8");
    await db.exec(sql);
    await db.query("insert into _local values ($1, $2)", [f, "applied"]);
  }
  if (!seed) return;
  const text = readFileSync(join(sqlDir, "seed.sql"), "utf8");
  const hash = createHash("sha1").update(text).digest("hex");
  if (done.get("seed") !== hash) {
    await db.transaction(async (t) => {
      await t.exec(text);
      await t.query("insert into _local values ('seed', $1) on conflict (name) do update set hash = excluded.hash", [hash]);
    });
  }
}
