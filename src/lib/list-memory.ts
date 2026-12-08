import { ONE_OFF } from "@/lib/list-params";

/** The lists whose filters, search, sort, page and view are remembered (per tab) so Back, Cancel and breadcrumbs return to them as left. */
export const LISTS: ReadonlySet<string> = new Set(["/leads", "/learners", "/quotes", "/connections", "/colleges", "/enrollments", "/activities", "/programs"]);

/** What to remember of a list's query string: all of it except the one-visit parameters (toast, popups). */
export function listQuery(search: string): string {
  const params = new URLSearchParams(search);
  for (const once of ONE_OFF) params.delete(once);
  return params.toString();
}

/**
 * Where "back to the list" goes: the fixed list path plus its remembered query. Not a list, or nothing remembered:
 * `path` unchanged. The stored text is re-parsed as query parameters and only ever appended after the fixed path, so a
 * tampered value can't point anywhere else.
 */
export function listHref(path: string, stored: string | null): string {
  const query = LISTS.has(path) && stored ? listQuery(stored) : "";
  return query ? `${path}?${query}` : path;
}
