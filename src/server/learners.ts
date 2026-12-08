import "server-only";
import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { colleges, leads, learners, pipelineStages, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { istDay, leadScope, learnerScope } from "./scope";
import { isoDate, likeTerm, num, oneOf, text } from "@/lib/list-params";
import { phoneSearch } from "@/lib/phone";

/** `stageId`: learners with at least one lead in that status. */
export type LearnerFilters = { q?: string; collegeId?: number; year?: number; ownerId?: number; stageId?: number; enrolment?: "enrolled" | "not"; /** A name from the Degree / Course list (students keep it as text in `qualification`). */ degree?: string; from?: string; to?: string; sort?: LearnerSort };
export const LEARNER_SORTS = ["newest", "oldest", "name_asc", "name_desc", "csv_code"] as const;
export type LearnerSort = (typeof LEARNER_SORTS)[number];
const stageCount = (kind: "open" | "won" | "lost") =>
  sql<number>`(select count(*)::int from ${leads} join ${pipelineStages} on ${pipelineStages.id} = ${leads.stageId} where ${leads.learnerId} = ${learners.id} and ${pipelineStages.kind} = ${kind})`;
const hasEnrolment = sql`exists (select 1 from ${leads} join ${pipelineStages} on ${pipelineStages.id} = ${leads.stageId} where ${leads.learnerId} = ${learners.id} and ${pipelineStages.kind} = 'won')`;
/** Learners whose every enquiry is finished (enrolled or lost) sink to the bottom of the list. */
const closed = sql`not exists (select 1 from ${leads} join ${pipelineStages} on ${pipelineStages.id} = ${leads.stageId} where ${leads.learnerId} = ${learners.id} and ${pipelineStages.kind} = 'open') and exists (select 1 from ${leads} where ${leads.learnerId} = ${learners.id})`;

/** The learner list's filters from the URL: shared by the page and its export, so an export matches the screen. */
export function learnerFiltersFrom(sp: Record<string, string | string[] | undefined>): LearnerFilters & { sort: LearnerSort } {
  return {
    q: text(sp.q),
    collegeId: num(sp.college),
    year: num(sp.year),
    ownerId: num(sp.owner),
    stageId: num(sp.stage),
    enrolment: oneOf(sp.status, ["enrolled", "not"] as const),
    degree: text(sp.degree),
    from: isoDate(sp.from),
    to: isoDate(sp.to),
    sort: oneOf(sp.sort, LEARNER_SORTS) ?? "newest",
  };
}

function conditions(session: Session, f: LearnerFilters): (SQL | undefined)[] {
  const c: (SQL | undefined)[] = [learnerScope(session)];
  if (f.collegeId) c.push(eq(learners.collegeId, f.collegeId));
  if (f.year) c.push(eq(learners.year, f.year));
  if (f.ownerId) c.push(eq(learners.ownerId, f.ownerId));
  if (f.degree) c.push(sql`lower(${learners.qualification}) = lower(${f.degree})`);
  if (f.stageId) c.push(sql`exists (select 1 from ${leads} where ${leads.learnerId} = ${learners.id} and ${leads.stageId} = ${f.stageId} and ${leadScope(session) ?? sql`true`})`);
  if (f.from) c.push(sql`${istDay(learners.createdAt)} >= ${f.from}::date`);
  if (f.to) c.push(sql`${istDay(learners.createdAt)} <= ${f.to}::date`);
  if (f.enrolment === "enrolled") c.push(hasEnrolment);
  if (f.enrolment === "not") c.push(sql`not ${hasEnrolment}`);
  const q = f.q?.trim();
  if (q) {
    const like = likeTerm(q);
    const digits = phoneSearch(q);
    c.push(
      or(
        ilike(learners.name, like),
        ilike(colleges.name, like),
        ilike(learners.company, like),
        ilike(learners.workDesignation, like),
        ilike(learners.branch, like),
        ilike(learners.city, like),
        sql`array_to_string(${learners.emailKeys}, ',') ilike ${like}`,
        digits ? sql`exists (select 1 from unnest(${learners.phoneKeys}) k where k like ${"%" + digits + "%"})` : undefined,
      ),
    );
  }
  return c;
}

const select = {
  id: learners.id,
  name: learners.name,
  phones: learners.phones,
  emails: learners.emails,
  branch: learners.branch,
  year: learners.year,
  city: learners.city,
  qualification: learners.qualification,
  kind: learners.kind,
  collegeId: learners.collegeId,
  company: learners.company,
  workDesignation: learners.workDesignation,
  experienceYears: learners.experienceYears,
  csvTitle: learners.csvTitle,
  csvCode: learners.csvCode,
  /** Where they study or work: the college for a student, the company for a working professional. */
  college: sql<string | null>`coalesce(${colleges.name}, ${learners.company})`,
  ownerId: learners.ownerId,
  owner: users.name,
  createdAt: learners.createdAt,
  enquiries: sql<number>`(select count(*)::int from ${leads} where ${leads.learnerId} = ${learners.id})`,
  enrolled: stageCount("won"),
  openEnquiries: stageCount("open"),
  lostEnquiries: stageCount("lost"),
};

function base(q: DbOrTx = db) {
  return q.select(select).from(learners).leftJoin(colleges, eq(colleges.id, learners.collegeId)).leftJoin(users, eq(users.id, learners.ownerId));
}
export type LearnerRow = Awaited<ReturnType<typeof base>>[number];

function learnerOrder(sort?: LearnerSort) {
  switch (sort) {
    case "oldest": return [asc(learners.createdAt), asc(learners.id)];
    case "name_asc": return [asc(learners.name), asc(learners.id)];
    case "name_desc": return [desc(learners.name), desc(learners.id)];
    // By the CSV's code; learners added by hand (no code) after them.
    case "csv_code": return [sql`lower(${learners.csvCode}) asc nulls last`, asc(learners.name), asc(learners.id)];
    // Default: newest first, with learners whose enquiries are all finished (enrolled / lost) at the end.
    default: return [sql`(${closed})`, desc(learners.createdAt), desc(learners.id)];
  }
}

export async function listLearners(session: Session, f: LearnerFilters, page: number, pageSize: number) {
  const where = and(...conditions(session, f));
  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    base().where(where).orderBy(...learnerOrder(f.sort)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ total: sql<number>`count(*)::int` }).from(learners).leftJoin(colleges, eq(colleges.id, learners.collegeId)).where(where),
  ]);
  return { rows, total };
}

export async function allLearners(session: Session, f: LearnerFilters) {
  return base().where(and(...conditions(session, f))).orderBy(asc(learners.id));
}

export async function getLearner(session: Session, id: number, q: DbOrTx = db) {
  const [row] = await base(q).where(and(eq(learners.id, id), learnerScope(session))).limit(1);
  return row ?? null;
}

export async function getLearnerLeads(learnerId: number) {
  return db
    .select({ id: leads.id, ownerId: leads.ownerId, title: leads.title, createdAt: leads.createdAt, finalFee: leads.finalFee, courseFee: leads.courseFee, stage: pipelineStages.name, kind: pipelineStages.kind })
    .from(leads)
    .innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .where(eq(leads.learnerId, learnerId))
    .orderBy(desc(leads.createdAt));
}

export async function getCollege(id: number) {
  const [row] = await db.select().from(colleges).where(eq(colleges.id, id)).limit(1);
  return row ?? null;
}

/** Type-ahead for "which learner?" pickers: a handful of matches by name, phone or email. */
export async function searchLearners(session: Session, q: string) {
  const like = likeTerm(q);
  const digits = phoneSearch(q);
  return db
    .select({ id: learners.id, name: learners.name, phones: learners.phones, emails: learners.emails, city: learners.city })
    .from(learners)
    .where(
      and(
        learnerScope(session),
        or(ilike(learners.name, like), sql`array_to_string(${learners.emailKeys}, ',') ilike ${like}`, digits ? sql`exists (select 1 from unnest(${learners.phoneKeys}) k where k like ${"%" + digits + "%"})` : undefined),
      ),
    )
    .orderBy(asc(learners.name))
    .limit(8);
}

export async function listColleges(q?: string) {
  const like = q?.trim() ? likeTerm(q.trim()) : undefined;
  return db
    .select({
      id: colleges.id,
      name: colleges.name,
      city: colleges.city,
      // Spelled out: in a query without joins Drizzle drops the table name from columns, which made this count wrong.
      learners: sql<number>`(select count(*)::int from ${learners} where ${learners}.college_id = ${colleges}.id)`,
    })
    .from(colleges)
    .where(like ? or(ilike(colleges.name, like), ilike(colleges.city, like)) : undefined)
    .orderBy(asc(colleges.name));
}
