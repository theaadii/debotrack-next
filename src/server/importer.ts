import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches, leadSources, leads, learners, pipelineStages, programs, roles, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { mapHeaders, type ColKey } from "@/lib/csv-schema";
import { computeFinalFee, type DiscountType } from "@/lib/fees";
import { keysFor, splitList } from "@/lib/phone";
import { emailProblem, LIMITS, listProblem, phoneProblem, tooLong } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { blankish, isReferral, parseDay, parseExperience, parseKind, placeholderName } from "@/lib/utils";
import { fromList } from "@/lib/education";
import { educationLists, fillBlankDetails, findCollegeByName, findExistingLearner, placeFor } from "./learner-service";
import { logSystemActivity } from "./leads";
import { learnerScope } from "./scope";

export type ImportOptions = {
  learnersOnly: boolean;
  defaultSourceId: number | null;
  /** "me", "round_robin", or a user id as text */
  assign: string;
  /** "Same for every row": when set, replaces the file's own column. */
  all: { collegeId?: number; branch?: string; year?: number | null };
};

export type ImportResult = {
  rows: number;
  learnersCreated: number;
  learnersUpdated: number;
  leadsCreated: number;
  leadsUpdated: number;
  failed: { row: number; reason: string }[];
  unknownColumns: string[];
};

const lc = (s: string) => s.trim().toLowerCase();
const num = (s: string) => {
  const n = Number(s.replace(/[,₹\s]/g, ""));
  return Number.isFinite(n) && s.trim() !== "" ? n : null;
};

export async function importSpreadsheet(session: Session, grid: string[][], opts: ImportOptions): Promise<ImportResult> {
  const headers = grid[0]!;
  const map = mapHeaders(headers);
  const result: ImportResult = { rows: 0, learnersCreated: 0, learnersUpdated: 0, leadsCreated: 0, leadsUpdated: 0, failed: [], unknownColumns: headers.filter((_, i) => map[i] === null && headers[i]) };

  if (!map.includes("name")) throw new Error("No “Learner Name” column found. The first row must be the column titles.");
  if (!map.includes("phone") && !map.includes("email")) throw new Error("No “Phone” or “Email” column found.");

  // Reference data, loaded once.
  const [sources, stages, people, progs, bats] = await Promise.all([
    db.select().from(leadSources),
    db.select().from(pipelineStages).orderBy(asc(pipelineStages.sortOrder)),
    db.select({ id: users.id, name: users.name, email: users.email, scope: roles.viewScope }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.active, true)),
    db.select().from(programs),
    db.select().from(batches),
  ]);
  const byName = <T extends { name: string }>(list: T[], v: string) => list.find((x) => lc(x.name) === lc(v));
  const firstOpen = stages.find((s) => s.kind === "open");
  if (!firstOpen) throw new Error("No pipeline status is set up.");
  const counsellors = people.filter((p) => p.scope === "own");
  const pool = counsellors.length ? counsellors : people.filter((p) => p.id === session.user.id);
  let turn = 0;
  const ownerFor = (): number => {
    if (session.user.viewScope === "own" || opts.assign === "me") return session.user.id;
    if (opts.assign === "round_robin") return pool[turn++ % pool.length]!.id;
    const id = Number(opts.assign);
    return people.some((p) => p.id === id) ? id : session.user.id;
  };

  const lists = await educationLists();
  const collegeCache = new Map<string, number | null>();
  const college = async (name: string) => {
    const k = lc(name);
    if (!collegeCache.has(k)) collegeCache.set(k, await findCollegeByName(name));
    return collegeCache.get(k) ?? null;
  };

  const scope = learnerScope(session);

  for (let r = 1; r < grid.length; r++) {
    const row = grid[r]!;
    const v: Partial<Record<ColKey, string>> = {};
    map.forEach((key, i) => {
      if (key) v[key] = key === "name" ? (row[i] ?? "").trim() : blankish((row[i] ?? "").trim());
    });
    if (Object.values(v).every((x) => !x)) continue;
    result.rows++;
    const line = r + 1;

    try {
      const name = placeholderName(v.name ?? "") ? "" : (v.name ?? "");
      const phones = splitList(v.phone ?? "");
      const emails = splitList(v.email ?? "");
      if (!name) throw new Error("Missing learner name.");
      if (phones.length === 0 && emails.length === 0) throw new Error("Needs a phone number or an email.");
      const bad =
        tooLong(name, LIMITS.name, "The name") ?? listProblem(phones, phoneProblem) ?? listProblem(emails, emailProblem) ??
        tooLong(opts.all.branch || v.branch, LIMITS.short, "The branch") ??
        tooLong(v.city, LIMITS.short, "The city") ?? tooLong(v.qualification, LIMITS.short, "The degree / course") ?? tooLong(v.title, LIMITS.short, "The title") ??
        tooLong(v.college, LIMITS.short, "The school / college / company") ?? tooLong(v.work_designation, LIMITS.short, "The work designation") ?? tooLong(v.remarks, LIMITS.long, "The remarks");
      if (bad) throw new Error(bad);
      const rowKind = parseKind(v.kind);
      if (rowKind === undefined) throw new Error(`Type “${v.kind}” isn't Student or Working professional.`);

      // Type comes from the file (empty = Student). A learner already saved keeps their own type: their details are filled
      // from the row only when the row's Type agrees (or is empty), so a college name never lands in a company or the reverse.
      // A student's college must be in the college list (otherwise the row is skipped); a professional's company is free text.
      const existingId = await findExistingLearner(phones, emails, scope);
      const [existing] = existingId ? await db.select({ kind: learners.kind, name: learners.name }).from(learners).where(eq(learners.id, existingId)).limit(1) : [];
      // One open lead per learner: a second import of the same person is skipped (the file's Lead ID column updates instead).
      if (existingId && !opts.learnersOnly && !v.lead_id) {
        const [open] = await db.select({ id: leads.id }).from(leads).innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId)).where(and(eq(leads.learnerId, existingId), eq(pipelineStages.kind, "open"))).limit(1);
        if (open) throw new Error(`${existing?.name ?? "This learner"} already has an open lead (#${open.id}), matched by phone or email.`);
      }
      const kind = existing?.kind ?? rowKind ?? "student";
      const useRow = !existing || rowKind === null || rowKind === existing.kind;
      const professional = kind === "professional";
      const collegeId = professional || !useRow ? null : (opts.all.collegeId ?? (v.college ? await college(v.college) : null));
      if (!professional && useRow && v.college && !opts.all.collegeId && !collegeId) throw new Error(`College “${v.college}” is not in the college list. Add it under Schools & Colleges, then import this row again.`);
      // Each type's own fields; the other type's stay NULL (the database refuses a mix). A saved professional's company is
      // only taken from a row that says Working professional (a sheet without Type has colleges in that column).
      const place = !useRow
        ? placeFor(kind, {})
        : professional
          ? placeFor("professional", { company: existing && rowKind === null ? null : v.college || null, workDesignation: v.work_designation || null, experienceYears: parseExperience(v.experience) })
          : placeFor("student", { collegeId, branch: fromList(lists.branches, opts.all.branch || v.branch), year: opts.all.year ?? parseYear(v.year), qualification: fromList(lists.degrees, v.qualification) });

      // ---------- check the enquiry's details first, so a bad row creates nothing
      const wantsEnquiry = !opts.learnersOnly;
      const program = wantsEnquiry && v.program ? byName(progs, v.program) : undefined;
      if (wantsEnquiry && v.program && !program) throw new Error(`Unknown program “${v.program}”.`);
      const batch = wantsEnquiry && v.batch ? bats.find((b) => lc(b.name) === lc(v.batch!) && (!program || b.programId === program.id)) : undefined;
      if (wantsEnquiry && v.batch && !batch) throw new Error(`Unknown batch “${v.batch}”.`);
      const programId = batch?.programId ?? program?.id ?? null;

      const stage = wantsEnquiry && v.stage ? byName(stages, v.stage) : firstOpen;
      if (wantsEnquiry && !stage) throw new Error(`Unknown stage “${v.stage}”.`);
      const source = wantsEnquiry && v.source ? byName(sources, v.source) : undefined;
      if (wantsEnquiry && v.source && !source) throw new Error(`Unknown source “${v.source}”.`);
      // Same rule as the lead form: a referral says who referred them; other sources keep nothing.
      const sourceName = source?.name ?? sources.find((x) => x.id === opts.defaultSourceId)?.name;
      const referredBy = wantsEnquiry && isReferral(sourceName) ? v.referred_by || null : null;
      if (wantsEnquiry && isReferral(sourceName) && !referredBy) throw new Error("The source is Referral but the “Referred By” column is empty.");
      const refLong = tooLong(referredBy, LIMITS.short, "Referred By");
      if (refLong) throw new Error(refLong);
      const closeDate = parseDay(v.expected_close_date);
      if (wantsEnquiry && v.expected_close_date && !closeDate) throw new Error(`“${v.expected_close_date}” is not a date. Write it as dd-mm-yyyy.`);

      // Who looks after this row: taken once, so "share equally" moves on by exactly one person per row.
      const assigned = ownerFor();
      let ownerId = assigned;
      if (wantsEnquiry && v.counsellor && session.user.viewScope === "all") {
        const p = people.find((x) => lc(x.name) === lc(v.counsellor!) || lc(x.email) === lc(v.counsellor!));
        if (!p) throw new Error(`Unknown counsellor “${v.counsellor}”.`);
        ownerId = p.id;
      }

      // ---------- the learner
      let learnerId = existingId;
      if (learnerId) {
        // Blank details are filled in and new phones / emails added; nothing saved is overwritten.
        if (await fillBlankDetails(learnerId, { ...place, city: v.city || null, phones, emails })) result.learnersUpdated++;
      } else {
        const [created] = await db
          .insert(learners)
          .values({ name, phones, emails, ...keysFor(phones, emails), ...place, city: v.city || null, ownerId: assigned })
          .returning({ id: learners.id });
        learnerId = created!.id;
        result.learnersCreated++;
      }
      if (opts.learnersOnly) continue;

      const courseFee = batch ? Number(batch.fee) : num(v.course_fee ?? "");
      const dtRaw = lc(v.discount_type ?? "");
      const discountType: DiscountType | null = dtRaw.startsWith("p") || dtRaw === "%" ? "percent" : dtRaw.startsWith("f") || dtRaw === "₹" ? "fixed" : null;
      const discountValue = num(v.discount_value ?? "");
      const useDiscount = discountType && discountValue && discountValue > 0;
      const finalFee = computeFinalFee(courseFee, useDiscount ? discountType : null, useDiscount ? discountValue : null);
      const programName = progs.find((p) => p.id === programId)?.name ?? null;
      const title = v.title || (batch ? `${programName} · ${batch.name}` : (programName ?? `${name} - Enquiry`));

      const values = {
        stageId: stage!.id, sourceId: source?.id ?? opts.defaultSourceId, referredBy, programId, batchId: batch?.id ?? null, title,
        courseFee: courseFee === null ? null : courseFee.toFixed(2), discountType: useDiscount ? discountType : null,
        discountValue: useDiscount ? discountValue!.toFixed(2) : null, finalFee: finalFee === null ? null : finalFee.toFixed(2),
        expectedCloseDate: closeDate, remarks: v.remarks || null, ownerId,
        closedAt: stage!.kind === "open" ? null : new Date(),
      };

      const leadId = Number(v.lead_id);
      if (v.lead_id && Number.isInteger(leadId)) {
        const [existing] = await db.select({ id: leads.id, ownerId: leads.ownerId }).from(leads).where(and(eq(leads.id, leadId), session.user.viewScope === "own" ? eq(leads.ownerId, session.user.id) : undefined)).limit(1);
        if (!existing) throw new Error(`Lead #${leadId} was not found.`);
        await db.update(leads).set({ ...values, updatedAt: new Date() }).where(eq(leads.id, leadId));
        if (existing.ownerId !== ownerId) {
          const name = (id: number | null) => people.find((p) => p.id === id)?.name ?? "Unassigned";
          await logSystemActivity(leadId, session.user.id, "Counsellor changed", `${name(existing.ownerId)} → ${name(ownerId)} (import)`);
        }
        result.leadsUpdated++;
      } else {
        const [created] = await db.insert(leads).values({ ...values, learnerId }).returning({ id: leads.id });
        await logSystemActivity(created!.id, session.user.id, "Lead imported");
        await logSystemActivity(created!.id, session.user.id, "Counsellor assigned", people.find((p) => p.id === ownerId)?.name ?? "Unassigned");
        result.leadsCreated++;
      }
    } catch (e) {
      result.failed.push({ row: line, reason: e instanceof Error ? e.message : "Could not import this row." });
    }
  }
  return result;
}
