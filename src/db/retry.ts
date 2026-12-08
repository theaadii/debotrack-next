/**
 * Errors where the statement certainly never reached the database (no connection could be had): safe to retry for
 * any statement. The others may have run already, so only a plain SELECT is retried after them.
 */
const NEVER_SENT = /timeout exceeded when trying to connect|due to connection timeout|ECONNREFUSED|ENOTFOUND/;
// Not "Query read timeout": the server keeps running the abandoned query, so each retry would add another copy of it.
const MAYBE_SENT = /Connection terminated unexpectedly|ECONNRESET|ETIMEDOUT|EPIPE/;
// Up to twice, because after a network change every idle connection can be dead, and each only shows it by failing
// (the pool then drops it).
export const MAX_RETRIES = 2;

/** Whether a query that failed with `message` may be run again; `retries` is how many times it has been already. */
export function shouldRetry(message: string, statement: string, retries: number) {
  if (retries >= MAX_RETRIES) return false;
  return NEVER_SENT.test(message) || (MAYBE_SENT.test(message) && /^\s*select\b/i.test(statement));
}

/** Runs `run`, again after a retryable error; `statement` is the SQL text. */
export async function withRetry<T>(run: () => Promise<T>, statement: string): Promise<T> {
  for (let retries = 0; ; retries++) {
    try {
      return await run();
    } catch (e) {
      const message = e instanceof Error ? e.message : "";
      if (!shouldRetry(message, statement, retries)) throw e;
      console.warn("[db] retrying after:", message);
    }
  }
}
