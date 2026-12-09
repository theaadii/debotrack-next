import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { pgConnection } from "./connection";
import { withRetry } from "./retry";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __pg?: Pool };

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");

/**
 * Supabase's transaction pooler (port 6543) is used in production. node-postgres sends one query at a time
 * and uses no prepared statements, which is what that pooler handles reliably.
 */
function makePool() {
  const pool = new Pool({
    ...pgConnection(url!),
    // Small: serverless instances each hold their own pool. On Vercel a few more, so one heavy request (an import, an
    // export) doesn't make every other request on the instance wait. Locally two: some networks drop bursts of new
    // connections (TCP retries at 1, 2, 4… s), which made dev pages take 4-9 s and hit connectionTimeoutMillis.
    max: process.env.VERCEL ? 5 : 2,
    connectionTimeoutMillis: 10_000, // fail fast instead of waiting for Vercel's 300 s kill
    // Vercel freezes idle instances, which leaves half-open connections: let go of them fast. A long-lived server (dev,
    // self-hosted) keeps them: every new connection is a TCP + TLS + pooler handshake (seconds on a lossy network),
    // and with 5 s every pause in clicking made the next page pay it, twice (session lookup, then the parallel queries).
    // The Supabase pooler keeps an idle client for minutes (checked: alive after 130 s).
    idleTimeoutMillis: process.env.VERCEL ? 5_000 : 60_000,
    maxLifetimeSeconds: 300,
    keepAlive: true,
    // Without it a query on a silently dead socket (wifi switch, NAT drop, sleep/resume) never answers: the page hangs
    // until a hard reload, and the pool slot stays taken. On timeout pg discards that connection. 30 s so heavy
    // dashboards, exports and imports are not cut. It also applies to statements inside a transaction, where the pool
    // does not see the error (drizzle releases the client without it), so a timed-out transaction's connection may go
    // back to the pool: keep transactions short.
    query_timeout: 30_000,
  });
  // An idle connection the pooler dropped is removed by the pool; without a listener that error would be thrown as uncaught.
  pool.on("error", (e) => console.warn("[db] idle connection dropped:", e.message));

  // drizzle sends every non-transaction query through pool.query: retry here, once for all callers (policy in ./retry).
  const query = pool.query.bind(pool) as (...a: unknown[]) => Promise<unknown>;
  pool.query = ((...args: unknown[]) => {
    const text = typeof args[0] === "string" ? args[0] : ((args[0] as { text?: string })?.text ?? "");
    return withRetry(() => query(...args), text);
  }) as typeof pool.query;
  return pool;
}

const pool = globalForDb.__pg ?? makePool();
if (process.env.NODE_ENV !== "production") globalForDb.__pg = pool;
// On Vercel, keeps the instance alive until idle connections are released, so a frozen instance
// does not leave half-open connections behind in the pooler.
// Vercel-only: it does nothing elsewhere, and its per-connect Date.now() trips the dev server's prerender check.
if (process.env.VERCEL) attachDatabasePool(pool);

export const db = drizzle(pool, { schema });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
/** For a function that can run on its own or inside a caller's transaction. Inside one, use only the transaction. */
export type DbOrTx = typeof db | Tx;
export { schema };
