import "server-only";
import { asc, count, eq, ilike, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { colleges, connections } from "@/db/schema";
import { likeTerm } from "@/lib/list-params";

/** The search text from the URL, cut the same way for the page and its export so both show the same rows. */
export const connectionQuery = (raw: unknown) => (typeof raw === "string" ? raw.trim().slice(0, 80) : "");

/** The Connections search (name, designation, college, phone, email); the query must left-join colleges. */
export function connectionSearch(q: string | undefined) {
  if (!q) return undefined;
  const like = likeTerm(q);
  return or(ilike(connections.name, like), ilike(connections.designation, like), ilike(colleges.name, like), ilike(connections.phone, like), ilike(connections.email, like));
}

/** A page of connections, grouped by institution. */
export async function listConnections(q: string, page: number, pageSize: number) {
  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    db
      // inInstitution is counted before the page is cut, so a group split over two pages still shows its full size.
      .select({ id: connections.id, name: connections.name, designation: connections.designation, branch: connections.branch, phone: connections.phone, email: connections.email, notes: connections.notes, collegeId: connections.collegeId, institution: colleges.name, inInstitution: sql<number>`(count(*) over (partition by ${colleges.name}))::int` })
      .from(connections)
      .leftJoin(colleges, eq(colleges.id, connections.collegeId))
      .where(connectionSearch(q))
      .orderBy(asc(colleges.name), asc(connections.name), asc(connections.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ total: count() }).from(connections).leftJoin(colleges, eq(colleges.id, connections.collegeId)).where(connectionSearch(q)),
  ]);
  return { rows, total };
}

export async function getConnection(id: number) {
  const [row] = await db.select().from(connections).where(eq(connections.id, id)).limit(1);
  return row ?? null;
}
