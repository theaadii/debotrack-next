import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";
import { pgConnection } from "./connection";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __pg?: Pool };

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (see .env.example)");

/**
 * Supabase's transaction pooler (port 6543) is used in production. node-postgres sends one query at a time
 * and uses no prepared statements, which is what that pooler handles reliably.
 */
function makePool() {
  return new Pool({
    ...pgConnection(url!),
    // Small: serverless instances each hold their own pool. On Vercel a few more, so one heavy request (an import, an
    // export) doesn't make every other request on the instance wait. Locally two: some networks drop bursts of new
    // connections (TCP retries at 1, 2, 4… s), which made dev pages take 4-9 s and hit connectionTimeoutMillis.
    max: process.env.VERCEL ? 5 : 2,
    connectionTimeoutMillis: 10_000, // fail fast instead of waiting for Vercel's 300 s kill
    idleTimeoutMillis: 5_000,
    maxLifetimeSeconds: 300,
    keepAlive: true,
  });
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
