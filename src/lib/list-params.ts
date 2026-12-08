/** Small, safe readers for list-page query parameters (they come straight from the address bar). */
type P = string | string[] | undefined;

export const text = (v: P): string | undefined => (Array.isArray(v) ? v[0] : v)?.slice(0, 80) || undefined;

export const num = (v: P): number | undefined => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

/** The ?page= number: at least 1, capped so a hand-edited address can't overflow the database offset. */
export const pageFrom = (v: P): number => Math.min(num(v) ?? 1, 10_000);

/** yyyy-mm-dd only, so a hand-edited address can never reach the database as a bad date. */
export const isoDate = (v: P): string | undefined => {
  const s = text(v);
  // Year 0000 round-trips below but Postgres has no year 0.
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s < "0001-01-01") return undefined;
  // Round trip: Date.parse rolls 2026-02-30 over to March, which Postgres' ::date then rejects with a 500.
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : undefined;
};

/** One click in a date-range picker: the first click starts a range, the second ends it (an earlier second click swaps the ends), a click after a full range starts over. */
export function nextRange(from: string, to: string, picked: string): { from: string; to: string } {
  if (!from || to) return { from: picked, to: "" };
  return picked < from ? { from: picked, to: from } : { from, to: picked };
}

export function oneOf<T extends string>(v: P, allowed: readonly T[]): T | undefined {
  const s = text(v);
  return allowed.find((a) => a === s);
}

/** Rows per page offered on the lists; the first is the default. The choice is kept in a cookie. */
export const PAGE_SIZES = [25, 50, 100] as const;
export const PAGE_SIZE_COOKIE = "dt_page_size";
export const pageSizeFrom = (v: unknown): number => PAGE_SIZES.find((n) => String(n) === String(v)) ?? PAGE_SIZES[0];

/** What a bulk action (select mode) answers: how many rows it changed, or why it refused. */
export type BulkResult = { ok: boolean; error?: string; count?: number };

/** What "send login details" answers: `done` got a new password and email, `failed` says why not (a password may already be changed), `remaining` were left for another go. */
export type SendResult = BulkResult & { done?: number[]; failed?: { id: number; reason: string }[]; remaining?: number };

/** The most users one "send login details" call handles (each is a password change plus an email, so a long list would time out half-done). */
export const SEND_BATCH = 25;

/** The most ids one bulk action takes; a longer selection is sent in pieces of this size. */
export const MAX_BULK = 500;

/** Ids sent by a bulk action from the browser: unique positive integers that fit the database, at most MAX_BULK. */
export function bulkIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is number => Number.isInteger(x) && x > 0 && x < 2 ** 31))].slice(0, MAX_BULK);
}

/** A bulk-edit field: undefined = leave unchanged, "" = clear (null), digits = that id, anything else = NaN (reject). */
export function patchId(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === "") return null;
  return typeof v === "string" && /^[1-9]\d{0,8}$/.test(v) ? Number(v) : Number.NaN;
}

/** A "contains" pattern for ILIKE, with what the person typed taken literally. */
export const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

/** Query parameters that belong to one visit (a toast, an open popup), not to how a list is filtered. */
export const ONE_OFF = ["saved", "error", "select", "import"];

/** A list's current filters and page, as query parameters. */
export function filterQuery(sp: Record<string, P>): URLSearchParams {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (!ONE_OFF.includes(k) && typeof v === "string" && v) q.set(k, v);
  return q;
}

/** `path` with those parameters, some of them changed. */
export function withQuery(path: string, query: URLSearchParams, change: Record<string, string> = {}): string {
  const q = new URLSearchParams(query);
  for (const [k, v] of Object.entries(change)) q.set(k, v);
  return q.size ? `${path}?${q}` : path;
}
