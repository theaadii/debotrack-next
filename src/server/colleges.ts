import "server-only";
import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { collegeDegrees, colleges, connections, degrees, leads, learners } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { learnerScope, leadScope } from "@/server/scope";

/** Every degree on offer, in the Settings order. */
export const allDegrees = () => db.select({ id: degrees.id, name: degrees.name }).from(degrees).orderBy(asc(degrees.sortOrder), asc(degrees.name));

/** The ids of the degrees a college offers. */
export const collegeDegreeIds = async (collegeId: number) => (await db.select({ id: collegeDegrees.degreeId }).from(collegeDegrees).where(eq(collegeDegrees.collegeId, collegeId))).map((r) => r.id);

/** Replaces the degrees a college offers. Only degrees that still exist are kept: one deleted meanwhile is simply left out. */
export async function setCollegeDegrees(tx: DbOrTx, collegeId: number, asked: number[]) {
  const ids = asked.length ? (await tx.select({ id: degrees.id }).from(degrees).where(inArray(degrees.id, asked))).map((d) => d.id) : [];
  await tx.delete(collegeDegrees).where(eq(collegeDegrees.collegeId, collegeId));
  if (ids.length) await tx.insert(collegeDegrees).values(ids.map((degreeId) => ({ collegeId, degreeId }))).onConflictDoNothing();
}

/** Everything the "Map" popup needs: every college, and the degree ids each one offers (by college id). */
export async function collegesForMapping() {
  const [list, rows] = await Promise.all([
    db.select({ id: colleges.id, name: colleges.name, city: colleges.city }).from(colleges).orderBy(asc(colleges.name)),
    db.select().from(collegeDegrees),
  ]);
  const offered: Record<number, number[]> = {};
  for (const r of rows) (offered[r.collegeId] ??= []).push(r.degreeId);
  return { colleges: list, offered };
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
