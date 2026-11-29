import "server-only";
import { ilike, or } from "drizzle-orm";
import { colleges, connections } from "@/db/schema";

/** The search text from the URL, cut the same way for the page and its export so both show the same rows. */
export const connectionQuery = (raw: unknown) => (typeof raw === "string" ? raw.trim().slice(0, 80) : "");

/** The Connections search (name, designation, college, phone, email); the query must left-join colleges. */
export function connectionSearch(q: string | undefined) {
  if (!q) return undefined;
  const like = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return or(ilike(connections.name, like), ilike(connections.designation, like), ilike(colleges.name, like), ilike(connections.phone, like), ilike(connections.email, like));
}
