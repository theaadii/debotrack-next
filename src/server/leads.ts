import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type DbOrTx } from "@/db";
import { activities, activityTypes, batches, colleges, leadSources, leads, learners, pipelineStages, programs, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { isoDate, likeTerm, num, oneOf, text } from "@/lib/list-params";
import { phoneSearch } from "@/lib/phone";
import { istDay, istToday, leadScope } from "./scope";

export type LeadFilters = {
  q?: string;
  stageId?: number;
  sourceId?: number;
  ownerId?: number;
  programId?: number;
  from?: string; // yyyy-mm-dd
  to?: string;
  /** Only enquiries whose status is of this kind ("won" = enrolled). */
  stageKind?: "open" | "won" | "lost";
  collegeId?: number;
  /** A name from the Degree / Course list (students keep it as text in `qualification`). */
  degree?: string;
  /** The CSV import's code (the learner's `csvCode`, compared ignoring case). */
  csv?: string;
  /** Date the enquiry was closed as won (the enrolment date). */
  enrolledFrom?: string;
  enrolledTo?: string;
  sort?: LeadSort;
};

export const LEAD_SORTS = ["newest", "oldest", "fee_desc", "fee_asc", "name", "csv_code", "enrolled_new", "enrolled_old"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];

/** The lead list's filters from the URL: shared by the page and its export, so an export matches the screen. */
export function leadFiltersFrom(sp: Record<string, string | string[] | undefined>): LeadFilters & { sort: LeadSort } {
  return {
    q: text(sp.q), stageId: num(sp.stage), sourceId: num(sp.source), ownerId: num(sp.owner), programId: num(sp.program), collegeId: num(sp.college),
    degree: text(sp.degree), csv: text(sp.csv), from: isoDate(sp.from), to: isoDate(sp.to),
    sort: oneOf(sp.sort, LEAD_SORTS.filter((x) => !x.startsWith("enrolled"))) ?? "newest",
  };
}

const feeExpr = sql`coalesce(${leads.finalFee}, ${leads.courseFee})`;

function leadOrder(sort?: LeadSort) {
  switch (sort) {
    case "oldest": return [asc(leads.createdAt), asc(leads.id)];
    case "fee_desc": return [sql`${feeExpr} desc nulls last`, desc(leads.id)];
    case "fee_asc": return [sql`${feeExpr} asc nulls last`, desc(leads.id)];
    case "name": return [asc(learners.name), asc(leads.id)];
    // By the learner's CSV code; learners added by hand (no code) after them.
    case "csv_code": return [sql`lower(${learners.csvCode}) asc nulls last`, asc(learners.name), asc(leads.id)];
    case "enrolled_new": return [sql`${leads.closedAt} desc nulls last`, desc(leads.id)];
    case "enrolled_old": return [sql`${leads.closedAt} asc nulls last`, asc(leads.id)];
    // Default: open enquiries first (newest on top), finished ones (won / lost) after them.
    default: return [sql`(${pipelineStages.kind} <> 'open')`, desc(leads.createdAt), desc(leads.id)];
  }
}


export function leadConditions(session: Session, f: LeadFilters): (SQL | undefined)[] {
  const c: (SQL | undefined)[] = [leadScope(session)];
  if (f.stageId) c.push(eq(leads.stageId, f.stageId));
  if (f.sourceId) c.push(eq(leads.sourceId, f.sourceId));
  if (f.ownerId) c.push(eq(leads.ownerId, f.ownerId));
  if (f.programId) c.push(eq(leads.programId, f.programId));
  if (f.stageKind) c.push(sql`${leads.stageId} in (select id from app.pipeline_stages where kind = ${f.stageKind})`);
  if (f.collegeId) c.push(eq(learners.collegeId, f.collegeId));
  if (f.degree) c.push(sql`lower(${learners.qualification}) = lower(${f.degree})`);
  if (f.csv) c.push(sql`lower(${learners.csvCode}) = lower(${f.csv})`);
  if (f.enrolledFrom) c.push(sql`${istDay(leads.closedAt)} >= ${f.enrolledFrom}::date`);
  if (f.enrolledTo) c.push(sql`${istDay(leads.closedAt)} <= ${f.enrolledTo}::date`);
  if (f.from) c.push(sql`${istDay(leads.createdAt)} >= ${f.from}::date`);
  if (f.to) c.push(sql`${istDay(leads.createdAt)} <= ${f.to}::date`);
  const q = f.q?.trim();
  if (q) {
    const like = likeTerm(q);
    const digits = phoneSearch(q);
    c.push(
      or(
        ilike(learners.name, like),
        ilike(leads.title, like),
        ilike(colleges.name, like),
        ilike(learners.company, like),
        sql`array_to_string(${learners.emailKeys}, ',') ilike ${like}`,
        digits ? sql`exists (select 1 from unnest(${learners.phoneKeys}) k where k like ${"%" + digits + "%"})` : undefined,
      ),
    );
  }
  return c;
}

const owner = alias(users, "owner");

export const leadRowSelect = {
  id: leads.id,
  title: leads.title,
  createdAt: leads.createdAt,
  updatedAt: leads.updatedAt,
  courseFee: leads.courseFee,
  discountType: leads.discountType,
  discountValue: leads.discountValue,
  finalFee: leads.finalFee,
  expectedCloseDate: leads.expectedCloseDate,
  remarks: leads.remarks,
  lostReason: leads.lostReason,
  sourceId: leads.sourceId,
  referredBy: leads.referredBy,
  programId: leads.programId,
  batchId: leads.batchId,
  closedAt: leads.closedAt,
  learnerId: learners.id,
  learner: learners.name,
  phones: learners.phones,
  emails: learners.emails,
  branch: learners.branch,
  year: learners.year,
  city: learners.city,
  qualification: learners.qualification,
  collegeId: learners.collegeId,
  company: learners.company,
  workDesignation: learners.workDesignation,
  experienceYears: learners.experienceYears,
  kind: learners.kind,
  csvTitle: learners.csvTitle,
  csvCode: learners.csvCode,
  college: sql<string | null>`coalesce(${colleges.name}, ${learners.company})`,
  stageId: pipelineStages.id,
  stage: pipelineStages.name,
  stageKind: pipelineStages.kind,
  source: leadSources.name,
  program: programs.name,
  batch: batches.name,
  ownerId: owner.id,
  owner: owner.name,
};

function joined(q: DbOrTx = db) {
  return q
    .select(leadRowSelect)
    .from(leads)
    .innerJoin(learners, eq(learners.id, leads.learnerId))
    .innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .leftJoin(colleges, eq(colleges.id, learners.collegeId))
    .leftJoin(leadSources, eq(leadSources.id, leads.sourceId))
    .leftJoin(programs, eq(programs.id, leads.programId))
    .leftJoin(batches, eq(batches.id, leads.batchId))
    .leftJoin(owner, eq(owner.id, leads.ownerId));
}

export type LeadRow = Awaited<ReturnType<typeof joined>>[number];

export async function listLeads(session: Session, f: LeadFilters, page: number, pageSize: number) {
  const where = and(...leadConditions(session, f));
  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    joined().where(where).orderBy(...leadOrder(f.sort)).limit(pageSize).offset((page - 1) * pageSize),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(leads)
      .innerJoin(learners, eq(learners.id, leads.learnerId))
      .leftJoin(colleges, eq(colleges.id, learners.collegeId))
      .where(where),
  ]);
  return { rows, total };
}

/**
 * The next open follow-up (a dated, not-done activity logged by a person) of each given lead: the earliest, so an overdue one wins.
 * One query for the whole page. `when` is decided by the database in IST, so no clock is read while rendering.
 */
export async function nextFollowUps(leadIds: number[]) {
  const out = new Map<number, { id: number; typeId: number | null; title: string; comment: string | null; startsAt: Date; when: "overdue" | "today" | "upcoming" }>();
  if (leadIds.length === 0) return out;
  const day = istDay(activities.startsAt);
  const rows = await db
    .selectDistinctOn([activities.leadId], {
      leadId: activities.leadId,
      id: activities.id,
      typeId: activities.typeId,
      title: activities.title,
      comment: activities.comment,
      startsAt: activities.startsAt,
      when: sql<"overdue" | "today" | "upcoming">`case when ${day} < ${istToday} then 'overdue' when ${day} = ${istToday} then 'today' else 'upcoming' end`,
    })
    .from(activities)
    .where(and(inArray(activities.leadId, leadIds), eq(activities.type, "user"), eq(activities.done, false), isNotNull(activities.startsAt)))
    .orderBy(activities.leadId, asc(activities.startsAt), asc(activities.id));
  for (const r of rows) if (r.leadId && r.startsAt) out.set(r.leadId, { id: r.id, typeId: r.typeId, title: r.title, comment: r.comment, startsAt: r.startsAt, when: r.when });
  return out;
}

/**
 * The CSV imports offered in the leads filter: those with leads the person can see, whose latest learner was added in the
 * last 3 months. `keep` (the CSV already applied) is always listed. Older imports only drop out of this dropdown: their
 * leads stay in the list and filterable by URL. The cutoff is `now()` in the database, so no clock is read while rendering.
 */
export async function recentCsvBatches(session: Session, keep?: string) {
  const added = sql`max(${learners.createdAt})`;
  return db
    .select({ code: sql<string>`min(${learners.csvCode})`, title: sql<string>`min(${learners.csvTitle})` })
    .from(leads)
    .innerJoin(learners, eq(learners.id, leads.learnerId))
    .where(and(sql`${learners.csvCode} is not null`, leadScope(session)))
    .groupBy(sql`lower(${learners.csvCode})`)
    .having(keep ? sql`${added} >= now() - interval '3 months' or lower(${learners.csvCode}) = lower(${keep})` : sql`${added} >= now() - interval '3 months'`)
    .orderBy(sql`${added} desc`);
}

/** Every matching enquiry (for export). */
export async function allLeads(session: Session, f: LeadFilters) {
  return joined()
    .where(and(...leadConditions(session, f)))
    .orderBy(...(f.sort ? leadOrder(f.sort) : [asc(leads.id)]));
}

export async function getLead(session: Session, id: number, q: DbOrTx = db) {
  const [row] = await joined(q).where(and(eq(leads.id, id), leadScope(session))).limit(1);
  return row ?? null;
}

/** Every entry of a lead's log, newest first. `when` (IST, decided by the database) is set for dated entries; `hasDate` is the kind's setting (false = a note). */
export async function getLeadActivities(leadId: number) {
  const day = istDay(activities.startsAt);
  return db
    .select({
      id: activities.id,
      type: activities.type,
      kind: activityTypes.name,
      typeId: activities.typeId,
      hasDate: activityTypes.hasDate,
      when: sql<"overdue" | "today" | "upcoming" | null>`case when ${activities.startsAt} is null then null when ${day} < ${istToday} then 'overdue' when ${day} = ${istToday} then 'today' else 'upcoming' end`,
      title: activities.title,
      comment: activities.comment,
      startsAt: activities.startsAt,
      done: activities.done,
      createdAt: activities.createdAt,
      user: users.name,
    })
    .from(activities)
    .leftJoin(users, eq(users.id, activities.userId))
    .leftJoin(activityTypes, eq(activityTypes.id, activities.typeId))
    .where(eq(activities.leadId, leadId))
    .orderBy(desc(activities.createdAt), desc(activities.id));
}

