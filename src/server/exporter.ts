import "server-only";
import { asc, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { collegeDegrees, colleges, connections, degrees, leads, learners } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { COLUMNS, LEARNER_TEMPLATE_KEYS, TEMPLATE_KEYS, type ColKey } from "@/lib/csv-schema";
import { allLeads, type LeadFilters } from "./leads";
import { allLearners, listColleges, type LearnerFilters } from "./learners";
import { leadScope, learnerScope } from "./scope";
import { toCsv, toXlsx } from "./spreadsheet";
import { connectionSearch } from "./connections";
import { EXPERIENCE_RANGES, formatDate, formatDateTime, istDate, yearLabel } from "@/lib/utils";

type Cell = string | number | null;
/** What an export shows for a value that was never set (the importer reads it back as empty). */
const NA = "N/A";
const experienceText = (n: number | null) => (n === null ? NA : (EXPERIENCE_RANGES.find((x) => x.value === n)?.label ?? String(n)));
const label = (key: ColKey) => COLUMNS.find((c) => c.key === key)!.label;

export type Built = { headers: string[]; rows: Cell[][] };

export async function buildLeadsExport(session: Session, filters: LeadFilters): Promise<Built> {
  const rows = await allLeads(session, filters);
  const keys = COLUMNS.map((c) => c.key);
  return {
    headers: keys.map(label),
    rows: rows.map((r) => {
      const by: Record<ColKey, Cell> = {
        lead_id: r.id, name: r.learner, phone: r.phones.join(", ") || NA, email: r.emails.join(", ") || NA, college: r.college ?? NA, branch: r.branch ?? NA,
        year: r.year ? yearLabel(r.year) : NA, title: r.title, source: r.source ?? NA, referred_by: r.referredBy ?? NA,
        kind: r.kind === "professional" ? "Working professional" : "Student", work_designation: r.workDesignation ?? NA, experience: experienceText(r.experienceYears),
        stage: r.stage, counsellor: r.owner ?? NA, course_fee: r.courseFee === null ? NA : Number(r.courseFee), expected_close_date: formatDate(r.expectedCloseDate),
        program: r.program ?? NA, batch: r.batch ?? NA, city: r.city ?? NA, qualification: r.qualification ?? NA,
        discount_type: r.discountType === "percent" ? "Percent" : r.discountType === "fixed" ? "Fixed" : NA,
        discount_value: r.discountValue === null ? NA : Number(r.discountValue), final_fee: r.finalFee === null ? NA : Number(r.finalFee),
        remarks: r.remarks ?? NA, lost_reason: r.lostReason ?? NA, created_at: formatDateTime(r.createdAt), closed_at: formatDateTime(r.closedAt),
      };
      return keys.map((k) => by[k]);
    }),
  };
}

export async function buildLearnersExport(session: Session, filters: LearnerFilters): Promise<Built> {
  const rows = await allLearners(session, filters);
  return {
    headers: ["Learner Name", "Phone", "Email", "School / College / Company", "Branch / Stream", "Year of Study", "City", "Degree / Course", "Work Designation", "Years of Experience", "Type", "Counsellor", "Leads", "Added On"],
    rows: rows.map((r) => [r.name, r.phones.join(", ") || NA, r.emails.join(", ") || NA, r.college ?? NA, r.branch ?? NA, r.year ? yearLabel(r.year) : NA, r.city ?? NA, r.qualification ?? NA, r.workDesignation ?? NA, experienceText(r.experienceYears), r.kind === "professional" ? "Working professional" : "Student", r.owner ?? NA, r.enquiries, formatDate(r.createdAt)]),
  };
}

export async function buildConnectionsExport(q?: string): Promise<Built> {
  const rows = await db
    .select({ name: connections.name, designation: connections.designation, branch: connections.branch, phone: connections.phone, email: connections.email, institution: colleges.name, notes: connections.notes })
    .from(connections)
    .leftJoin(colleges, eq(colleges.id, connections.collegeId))
    .where(connectionSearch(q))
    .orderBy(asc(colleges.name), asc(connections.name));
  return { headers: ["Name", "Designation", "Branch / Stream", "Phone", "Email", "School / College", "Notes"], rows: rows.map((r) => [r.name, r.designation ?? NA, r.branch ?? NA, r.phone ?? NA, r.email ?? NA, r.institution ?? NA, r.notes ?? NA]) };
}

/** Schools & colleges with how many students, leads and connections each has (only what this person may see; N/A otherwise) and the degrees mapped to it. */
export async function buildCollegesExport(session: Session, q?: string): Promise<Built> {
  const [rows, mapped, students, enquiries, people] = await Promise.all([
    listColleges(q),
    db.select({ collegeId: collegeDegrees.collegeId, name: degrees.name }).from(collegeDegrees).innerJoin(degrees, eq(degrees.id, collegeDegrees.degreeId)).orderBy(asc(degrees.sortOrder), asc(degrees.name)),
    db.select({ id: learners.collegeId, n: count() }).from(learners).where(learnerScope(session)).groupBy(learners.collegeId),
    session.can("leads.view") ? db.select({ id: learners.collegeId, n: count() }).from(leads).innerJoin(learners, eq(learners.id, leads.learnerId)).where(leadScope(session)).groupBy(learners.collegeId) : null,
    session.can("connections.view") ? db.select({ id: connections.collegeId, n: count() }).from(connections).groupBy(connections.collegeId) : null,
  ]);
  const by = (list: { id: number | null; n: number }[] | null) => { const m = new Map(list?.map((r) => [r.id, r.n])); return (id: number): Cell => (list ? (m.get(id) ?? 0) : NA); };
  const [studentsOf, leadsOf, connectionsOf] = [by(students), by(enquiries), by(people)];
  const degreesOf = new Map<number, string[]>();
  for (const d of mapped) degreesOf.set(d.collegeId, [...(degreesOf.get(d.collegeId) ?? []), d.name]);
  return {
    headers: ["name", "city", "students", "leads", "connections", "degrees"],
    rows: rows.map((c) => [c.name, c.city ?? NA, studentsOf(c.id), leadsOf(c.id), connectionsOf(c.id), degreesOf.get(c.id)?.join("; ") || NA]),
  };
}

export function buildTemplate(kind: "leads" | "learners" | "connections" | "colleges"): Built {
  if (kind === "colleges") return { headers: ["Name", "City"], rows: [["Sample Engineering College", "Nashik"]] };
  if (kind === "connections") return { headers: ["Name", "Designation", "Phone", "Email", "School / College", "Notes"], rows: [["Dr. A. Sharma", "HOD", "98765 43210", "sharma@college.edu", "Sample Engineering College", "Met at the campus drive"]] };
  const keys = kind === "learners" ? LEARNER_TEMPLATE_KEYS : TEMPLATE_KEYS;
  // One student row and one working-professional row, so both shapes are shown.
  const student: Partial<Record<ColKey, Cell>> = { name: "Asha Verma", phone: "98765 43210", email: "asha@example.com", kind: "Student", college: "Sample Engineering College", qualification: "BE", branch: "Computer Engineering", year: "3rd Year", city: "Pune", source: "Web", remarks: "Interested in the weekend batch" };
  const pro: Partial<Record<ColKey, Cell>> = { name: "Rohan Kulkarni", phone: "91234 56789", kind: "Working professional", college: "Acme Software Pvt Ltd", work_designation: "QA Engineer", experience: "1-3 years", city: "Nashik", source: "Referral", referred_by: "Asha Verma" };
  return { headers: keys.map(label), rows: [student, pro].map((r) => keys.map((k) => r[k] ?? "")) };
}

export async function fileResponse(built: Built, format: string, baseName: string): Promise<Response> {
  const day = istDate();
  if (format === "csv") {
    return new Response(toCsv(built.headers, built.rows), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${baseName}-${day}.csv"`, "Cache-Control": "no-store" },
    });
  }
  const buf = await toXlsx(baseName, built.headers, built.rows);
  return new Response(new Uint8Array(buf), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${baseName}-${day}.xlsx"`, "Cache-Control": "no-store" },
  });
}
