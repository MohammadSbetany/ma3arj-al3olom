import "server-only";
import pg from "pg";
import type { Query } from "./index";

// bigint ids fit in a JavaScript number here; match what the local driver returns
pg.types.setTypeParser(20, Number);

export async function openRemote() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5, idleTimeoutMillis: 10_000 });
  return {
    async tx<T>(fn: (q: Query) => Promise<T>): Promise<T> {
      const c = await pool.connect();
      const q: Query = async (text, params) => (await c.query(text, params as unknown[])).rows;
      try {
        await c.query("begin");
        const out = await fn(q);
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}
