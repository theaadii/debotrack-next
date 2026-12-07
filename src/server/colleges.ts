import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { collegeDegrees, colleges, connections, degrees, leads, learners } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { learnerScope, leadScope } from "@/server/scope";

/** Every degree on offer, in the Settings order. */
export const allDegrees = () => db.select({ id: degrees.id, name: degrees.name }).from(degrees).orderBy(asc(degrees.sortOrder), asc(degrees.name));

/** The degrees each of these colleges offers, as degree ids by college id. */
export async function degreeIdsByCollege(collegeIds: number[]) {
  const map = new Map<number, number[]>();
  if (collegeIds.length === 0) return map;
  const rows = await db.select().from(collegeDegrees).where(inArray(collegeDegrees.collegeId, collegeIds));
  for (const r of rows) map.set(r.collegeId, [...(map.get(r.collegeId) ?? []), r.degreeId]);
  return map;
}

/** A college's own page: its details, the degrees it offers, its connections, and how many students and leads it has brought. */
export async function getCollegeProfile(session: Session, id: number) {
  const [college] = await db.select().from(colleges).where(eq(colleges.id, id)).limit(1);
  if (!college) return null;
  const [mapped, people, [students], [enquiries]] = await Promise.all([
    db
      .select({ id: degrees.id, name: degrees.name })
      .from(collegeDegrees)
      .innerJoin(degrees, eq(degrees.id, collegeDegrees.degreeId))
      .where(eq(collegeDegrees.collegeId, id))
      .orderBy(asc(degrees.sortOrder), asc(degrees.name)),
    // Contact details follow the Connections permission, not the learners one.
    !session.can("connections.view") ? Promise.resolve(null) : db
      .select({ id: connections.id, name: connections.name, designation: connections.designation, branch: connections.branch, phone: connections.phone, email: connections.email })
      .from(connections)
      .where(eq(connections.collegeId, id))
      .orderBy(asc(connections.name), asc(connections.id)),
    db.select({ n: count() }).from(learners).where(and(eq(learners.collegeId, id), learnerScope(session))),
    session.can("leads.view")
      ? db.select({ n: count() }).from(leads).innerJoin(learners, eq(learners.id, leads.learnerId)).where(and(eq(learners.collegeId, id), leadScope(session)))
      : Promise.resolve([{ n: null }]),
  ]);
  return { college, degrees: mapped, connections: people, students: students?.n ?? 0, leads: enquiries?.n ?? null };
}
