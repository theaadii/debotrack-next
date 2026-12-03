import "server-only";
import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { activities, activityTypes, batches, colleges, leadSources, leads, learners, pipelineStages, programs, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { isoDate, num, oneOf, text } from "@/lib/list-params";
import { phoneSearch } from "@/lib/phone";
import { istDay, leadScope } from "./scope";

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
  minFee?: number;
  maxFee?: number;
  /** Date the enquiry was closed as won (the enrolment date). */
  enrolledFrom?: string;
  enrolledTo?: string;
  sort?: LeadSort;
};

export const LEAD_SORTS = ["newest", "oldest", "fee_desc", "fee_asc", "name", "enrolled_new", "enrolled_old"] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];

/** The lead list's filters from the URL: shared by the page and its export, so an export matches the screen. */
export function leadFiltersFrom(sp: Record<string, string | string[] | undefined>): LeadFilters & { sort: LeadSort } {
  return {
    q: text(sp.q), stageId: num(sp.stage), sourceId: num(sp.source), ownerId: num(sp.owner), programId: num(sp.program), collegeId: num(sp.college),
    minFee: num(sp.min_fee), maxFee: num(sp.max_fee), from: isoDate(sp.from), to: isoDate(sp.to),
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
    case "enrolled_new": return [sql`${leads.closedAt} desc nulls last`, desc(leads.id)];
    case "enrolled_old": return [sql`${leads.closedAt} asc nulls last`, asc(leads.id)];
    // Default: open enquiries first (newest on top), finished ones (won / lost) after them.
    default: return [sql`(${pipelineStages.kind} <> 'open')`, desc(leads.createdAt), desc(leads.id)];
  }
}

const esc = (s: string) => s.replace(/[\\%_]/g, "\\$&");

export function leadConditions(session: Session, f: LeadFilters): (SQL | undefined)[] {
  const c: (SQL | undefined)[] = [leadScope(session)];
  if (f.stageId) c.push(eq(leads.stageId, f.stageId));
  if (f.sourceId) c.push(eq(leads.sourceId, f.sourceId));
  if (f.ownerId) c.push(eq(leads.ownerId, f.ownerId));
  if (f.programId) c.push(eq(leads.programId, f.programId));
  if (f.stageKind) c.push(sql`${leads.stageId} in (select id from app.pipeline_stages where kind = ${f.stageKind})`);
  if (f.collegeId) c.push(eq(learners.collegeId, f.collegeId));
  if (f.minFee !== undefined) c.push(sql`${feeExpr} >= ${f.minFee}`);
  if (f.maxFee !== undefined) c.push(sql`${feeExpr} <= ${f.maxFee}`);
  if (f.enrolledFrom) c.push(sql`${istDay(leads.closedAt)} >= ${f.enrolledFrom}::date`);
  if (f.enrolledTo) c.push(sql`${istDay(leads.closedAt)} <= ${f.enrolledTo}::date`);
  if (f.from) c.push(sql`${istDay(leads.createdAt)} >= ${f.from}::date`);
  if (f.to) c.push(sql`${istDay(leads.createdAt)} <= ${f.to}::date`);
  const q = f.q?.trim();
  if (q) {
    const like = `%${esc(q)}%`;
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

function joined() {
  return db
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

/** Every matching enquiry (for export). */
export async function allLeads(session: Session, f: LeadFilters) {
  return joined()
    .where(and(...leadConditions(session, f)))
    .orderBy(...(f.sort ? leadOrder(f.sort) : [asc(leads.id)]));
}

export async function getLead(session: Session, id: number) {
  const [row] = await joined().where(and(eq(leads.id, id), leadScope(session))).limit(1);
  return row ?? null;
}

export async function getLeadActivities(leadId: number) {
  return db
    .select({
      id: activities.id,
      type: activities.type,
      kind: activityTypes.name,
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

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Logs an automatic entry on a lead's timeline; pass `q` to write inside a transaction. */
export async function logSystemActivity(leadId: number, userId: number | null, title: string, comment?: string, q: typeof db | Tx = db) {
  await q.insert(activities).values({ leadId, userId, type: "system", title, comment: comment ?? null, done: true });
}

type StageRow = { id: number; name: string; kind: "open" | "won" | "lost" };

/** What moving a lead to `stage` writes: open clears the close date and reason, won/lost close it, lost keeps a reason. */
export function stageChange(stage: StageRow, reason: string | null) {
  return { stageId: stage.id, closedAt: stage.kind === "open" ? null : new Date(), lostReason: stage.kind === "lost" ? reason : null };
}

/** The timeline note for a status change, e.g. "In Progress -> Lost (too expensive)". */
export function stageChangeNote(from: string, stage: StageRow, reason: string | null) {
  return `${from} → ${stage.name}${stage.kind === "lost" && reason ? ` (${reason})` : ""}`;
}
