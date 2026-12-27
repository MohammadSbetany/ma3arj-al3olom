import "server-only";
import pg from "pg";
import type { Query } from "./index";

// bigint ids fit in a JavaScript number here; match what the local driver returns
pg.types.setTypeParser(20, Number);

const isLocal = (url: string) => /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url);

export async function openRemote() {
  const url = process.env.DATABASE_URL ?? "";
  const ca = process.env.DATABASE_CA_CERT?.replaceAll("\\n", "\n");
  const pool = new pg.Pool({
    connectionString: url, max: Number(process.env.DATABASE_POOL || 5), idleTimeoutMillis: 10_000, connectionTimeoutMillis: 15_000,
    // always encrypted on the way to another machine; with the certificate it also proves which machine. An sslmode in the address wins.
    ssl: isLocal(url) ? undefined : ca ? { ca } : { rejectUnauthorized: false },
  });
  // an idle connection that breaks must not stop the server
  pool.on("error", (e) => console.error("database connection lost:", e.message));
  return {
    async tx<T>(fn: (q: Query) => Promise<T>): Promise<T> {
      const c = await pool.connect();
      const q: Query = async (text, params) => (await c.query(text, params as unknown[])).rows;
      try {
        // one message: a stuck query must not hold one of the few connections
        await c.query("begin; set local statement_timeout = '15s'; set local idle_in_transaction_session_timeout = '15s'");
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
