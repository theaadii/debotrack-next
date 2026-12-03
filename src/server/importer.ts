import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches, leadSources, leads, learners, pipelineStages, programs, roles, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { mapHeaders, type ColKey } from "@/lib/csv-schema";
import { computeFinalFee, courseFeeFor, discountProblem, type DiscountType } from "@/lib/fees";
import { keysFor, splitList } from "@/lib/phone";
import { emailProblem, LIMITS, listProblem, phoneProblem, tooLong } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { blankish, isReferral, parseDay, parseExperience, parseId, parseKind, placeholderName } from "@/lib/utils";
import { fromList } from "@/lib/education";
import { educationLists, fillBlankDetails, findCollegeByName, findExistingLearner, placeFor } from "./learner-service";
import { logSystemActivity, stageChange, stageChangeNote } from "./leads";
import { ImportError } from "./spreadsheet";
import { leadScope, learnerScope } from "./scope";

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
const saved = (s: string | null | undefined) => (s === null || s === undefined ? null : Number(s));
const money = (n: number | null) => (n === null ? null : n.toFixed(2));

/** A number cell such as "₹ 12,500" or "Rs. 5000/-". Anything unreadable stops the row rather than saving nothing. */
function amount(raw: string, what: string): number {
  const t = raw.replace(/[,₹\s]/g, "").replace(/^(rs\.?|inr)/i, "").replace(/\/-$/, "");
  const n = Number(t);
  if (!/\d/.test(t) || !Number.isFinite(n) || n < 0 || n > 10_000_000) throw new ImportError(`${what} “${raw}” isn't a valid amount.`);
  return n;
}

export async function importSpreadsheet(session: Session, grid: string[][], opts: ImportOptions): Promise<ImportResult> {
  const headers = grid[0]!;
  const map = mapHeaders(headers);
  const result: ImportResult = { rows: 0, learnersCreated: 0, learnersUpdated: 0, leadsCreated: 0, leadsUpdated: 0, failed: [], unknownColumns: headers.filter((_, i) => map[i] === null && headers[i]) };

  // A sheet of Lead IDs only updates, so it needs no more than the columns being changed.
  if (opts.learnersOnly || !map.includes("lead_id")) {
    if (!map.includes("name")) throw new ImportError("No “Learner Name” column found. The first row must be the column titles.");
    if (!map.includes("phone") && !map.includes("email")) throw new ImportError("No “Phone” or “Email” column found.");
  }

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
  if (!firstOpen) throw new ImportError("No pipeline status is set up.");
  const counsellors = people.filter((p) => p.scope === "own");
  const pool = counsellors.length ? counsellors : people.filter((p) => p.id === session.user.id);
  let turn = 0;
  const ownerFor = (): number => {
    if (session.user.viewScope === "own" || opts.assign === "me") return session.user.id;
    if (opts.assign === "round_robin") return pool[turn++ % pool.length]!.id;
    const id = Number(opts.assign);
    return people.some((p) => p.id === id) ? id : session.user.id;
  };
  const nameOf = async (id: number | null) =>
    (id && (people.find((p) => p.id === id)?.name ?? (await db.select({ name: users.name }).from(users).where(eq(users.id, id)).limit(1))[0]?.name)) || "Unassigned";

  const lists = await educationLists();
  const collegeCache = new Map<string, number | null>();
  const college = async (name: string) => {
    const k = lc(name);
    if (!collegeCache.has(k)) collegeCache.set(k, await findCollegeByName(name));
    return collegeCache.get(k) ?? null;
  };

  const scope = learnerScope(session);
  const wantsEnquiry = !opts.learnersOnly;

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
      // A Lead ID updates that lead, and its own learner: never whoever happens to share the phone.
      let lead: typeof leads.$inferSelect | undefined;
      if (wantsEnquiry && v.lead_id) {
        if (!session.can("leads.edit")) throw new ImportError("A row with a Lead ID changes that lead, and you don't have permission to edit leads.");
        const id = parseId(v.lead_id);
        if (Number.isInteger(id)) [lead] = await db.select().from(leads).where(and(eq(leads.id, id), leadScope(session))).limit(1);
        if (!lead) throw new ImportError(`Lead #${v.lead_id} was not found.`);
      }
      const [own] = lead ? await db.select({ name: learners.name, phones: learners.phones, emails: learners.emails }).from(learners).where(eq(learners.id, lead.learnerId)).limit(1) : [];

      // An update keeps what it leaves empty, and isn't held up by an old saved number that today's rules refuse.
      const typedName = placeholderName(v.name ?? "") ? "" : (v.name ?? "");
      const name = own?.name ?? typedName;
      const phones = splitList(v.phone ?? "");
      const emails = splitList(v.email ?? "");
      if (!name) throw new ImportError("Missing learner name.");
      if (!lead && phones.length === 0 && emails.length === 0) throw new ImportError("Needs a phone number or an email.");
      const bad =
        tooLong(own ? null : name, LIMITS.name, "The name") ?? listProblem(phones.filter((p) => !own?.phones.includes(p)), phoneProblem) ?? listProblem(emails.filter((e) => !own?.emails.includes(e)), emailProblem) ??
        tooLong(opts.all.branch || v.branch, LIMITS.short, "The branch") ??
        tooLong(v.city, LIMITS.short, "The city") ?? tooLong(v.qualification, LIMITS.short, "The degree / course") ?? tooLong(v.title, LIMITS.short, "The title") ??
        tooLong(v.college, LIMITS.short, "The school / college / company") ?? tooLong(v.work_designation, LIMITS.short, "The work designation") ?? tooLong(v.remarks, LIMITS.long, "The remarks");
      if (bad) throw new ImportError(bad);
      const rowKind = parseKind(v.kind);
      if (rowKind === undefined) throw new ImportError(`Type “${v.kind}” isn't Student or Working professional.`);

      // Type comes from the file (empty = Student). A learner already saved keeps their own type: their details are filled
      // from the row only when the row's Type agrees (or is empty), so a college name never lands in a company or the reverse.
      // A student's college must be in the college list (otherwise the row is skipped); a professional's company is free text.
      const existingId = lead?.learnerId ?? (await findExistingLearner(phones, emails, scope));
      const [existing] = existingId ? await db.select({ kind: learners.kind, name: learners.name }).from(learners).where(eq(learners.id, existingId)).limit(1) : [];
      // One open lead per learner: a second import of the same person is skipped (the file's Lead ID column updates instead).
      if (existingId && wantsEnquiry && !lead) {
        const [open] = await db.select({ id: leads.id }).from(leads).innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId)).where(and(eq(leads.learnerId, existingId), eq(pipelineStages.kind, "open"))).limit(1);
        if (open) throw new ImportError(`${existing?.name ?? "This learner"} already has an open lead (#${open.id}), matched by phone or email.`);
      }
      const kind = existing?.kind ?? rowKind ?? "student";
      const useRow = !existing || rowKind === null || rowKind === existing.kind;
      const professional = kind === "professional";
      const collegeId = professional || !useRow ? null : (opts.all.collegeId ?? (v.college ? await college(v.college) : null));
      if (!professional && useRow && v.college && !opts.all.collegeId && !collegeId) throw new ImportError(`College “${v.college}” is not in the college list. Add it under Schools & Colleges, then import this row again.`);
      // Each type's own fields; the other type's stay NULL (the database refuses a mix). A saved professional's company is
      // only taken from a row that says Working professional (a sheet without Type has colleges in that column).
      const place = !useRow
        ? placeFor(kind, {})
        : professional
          ? placeFor("professional", { company: existing && rowKind === null ? null : v.college || null, workDesignation: v.work_designation || null, experienceYears: parseExperience(v.experience) })
          : placeFor("student", { collegeId, branch: fromList(lists.branches, opts.all.branch || v.branch), year: opts.all.year ?? parseYear(v.year), qualification: fromList(lists.degrees, v.qualification) });

      // ---------- check the enquiry's details first, so a bad row creates nothing
      const program = wantsEnquiry && v.program ? byName(progs, v.program) : undefined;
      if (wantsEnquiry && v.program && !program) throw new ImportError(`Unknown program “${v.program}”.`);
      let matches = wantsEnquiry && v.batch ? bats.filter((b) => lc(b.name) === lc(v.batch!) && (!program || b.programId === program.id)) : [];
      if (wantsEnquiry && v.batch && matches.length === 0) throw new ImportError(`Unknown batch “${v.batch}”.`);
      // Batch names repeat between programs: an update can tell from the lead's own, a new row has to say.
      if (matches.length > 1 && lead) {
        const current = matches.find((b) => b.id === lead!.batchId);
        matches = current ? [current] : matches.filter((b) => b.programId === lead!.programId);
      }
      if (wantsEnquiry && v.batch && matches.length !== 1) throw new ImportError(`More than one program has a batch “${v.batch}”. Fill the Program column.`);
      const batch = matches[0];
      if (lead?.batchId && program && !batch && bats.find((b) => b.id === lead!.batchId)?.programId !== program.id) throw new ImportError(`The lead's batch isn't in “${program.name}”. Fill the Batch column too.`);

      const stage = wantsEnquiry && v.stage ? byName(stages, v.stage) : undefined;
      if (wantsEnquiry && v.stage && !stage) throw new ImportError(`Unknown stage “${v.stage}”.`);
      const source = wantsEnquiry && v.source ? byName(sources, v.source) : undefined;
      if (wantsEnquiry && v.source && !source) throw new ImportError(`Unknown source “${v.source}”.`);
      // Same rule as the lead form: a referral says who referred them; other sources keep nothing.
      const sourceId = source?.id ?? (lead ? lead.sourceId : opts.defaultSourceId);
      const referral = isReferral(sources.find((x) => x.id === sourceId)?.name);
      const referredBy = wantsEnquiry && referral ? v.referred_by || lead?.referredBy || null : null;
      if (wantsEnquiry && referral && !referredBy && (!lead || sourceId !== lead.sourceId)) throw new ImportError("The source is Referral but the “Referred By” column is empty.");
      const refLong = tooLong(referredBy, LIMITS.short, "Referred By");
      if (refLong) throw new ImportError(refLong);
      const closeDate = parseDay(v.expected_close_date);
      if (wantsEnquiry && v.expected_close_date && !closeDate) throw new ImportError(`“${v.expected_close_date}” is not a date. Write it as dd-mm-yyyy.`);

      // Who looks after this row. A new row takes a turn once, so "share equally" moves on by exactly one person;
      // an update keeps the lead's counsellor unless the file names another.
      const assigned = lead ? null : ownerFor();
      let ownerId = lead ? lead.ownerId : assigned;
      // An exported file names whoever has the lead (even if their sign-in is now off, or someone shares the name): no change.
      if (wantsEnquiry && v.counsellor && session.user.viewScope === "all" && !(lead && lc(v.counsellor) === lc(await nameOf(lead.ownerId)))) {
        const hits = people.filter((x) => lc(x.name) === lc(v.counsellor!) || lc(x.email) === lc(v.counsellor!));
        if (hits.length > 1) throw new ImportError(`More than one user is called “${v.counsellor}”. Use their email instead.`);
        if (!hits[0]) throw new ImportError(`Unknown counsellor “${v.counsellor}”.`);
        ownerId = hits[0].id;
      }

      // ---------- the fee: from the batch, and a saved one only changes with the batch (or with the cells given)
      const batchChanged = !!batch && batch.id !== lead?.batchId;
      const batchId = batch?.id ?? lead?.batchId ?? null;
      const programId = batch?.programId ?? program?.id ?? lead?.programId ?? null;
      const batchFee = bats.find((b) => b.id === batchId)?.fee;
      let courseFee = courseFeeFor(lead && { batchId: lead.batchId, courseFee: saved(lead.courseFee) }, batchId, batchFee === undefined ? null : Number(batchFee));
      if (wantsEnquiry && !batchId && v.course_fee) courseFee = amount(v.course_fee, "Course Fee");

      let discountType: DiscountType | null = (lead?.discountType as DiscountType | null | undefined) ?? null;
      let discountValue = saved(lead?.discountValue);
      const dtRaw = wantsEnquiry ? lc(v.discount_type ?? "") : "";
      if (dtRaw) {
        discountType = dtRaw.startsWith("p") || dtRaw === "%" ? "percent" : dtRaw.startsWith("f") || dtRaw === "₹" ? "fixed" : null;
        if (!discountType) throw new ImportError(`Discount Type “${v.discount_type}” isn't Percent or Fixed.`);
      }
      if (wantsEnquiry && v.discount_value) {
        const percent = v.discount_value.endsWith("%");
        if (percent && dtRaw && discountType === "fixed") throw new ImportError(`Discount “${v.discount_value}” is a percentage but the Discount Type is Fixed.`);
        if (percent) discountType = "percent";
        discountValue = amount(v.discount_value.replace(/\s*%$/, ""), "Discount");
      }
      const type = discountType && discountValue ? discountType : null;
      const value = type ? discountValue : null;
      const feeChanged = !lead || courseFee !== saved(lead.courseFee) || type !== lead.discountType || value !== saved(lead.discountValue);
      if (wantsEnquiry && feeChanged) {
        const problem = discountProblem(discountType, discountValue, courseFee);
        if (problem) throw new ImportError(problem.field === "discount_type" ? "Fill the Discount Type column (Percent or Fixed)." : problem.message);
      }
      const finalFee = feeChanged ? computeFinalFee(courseFee, type, value) : saved(lead!.finalFee);

      // ---------- the learner
      let learnerId = existingId;
      if (learnerId) {
        // Blank details are filled in and new phones / emails added; nothing saved is overwritten.
        if (await fillBlankDetails(learnerId, { ...place, city: v.city || null, phones, emails })) result.learnersUpdated++;
      } else {
        const [created] = await db
          .insert(learners)
          .values({ name, phones, emails, ...keysFor(phones, emails), ...place, city: v.city || null, ownerId })
          .returning({ id: learners.id });
        learnerId = created!.id;
        result.learnersCreated++;
      }
      if (!wantsEnquiry) continue;

      const programName = progs.find((p) => p.id === programId)?.name ?? null;
      const autoTitle = batch ? `${programName} · ${batch.name}` : (programName ?? `${name} - Enquiry`);
      const values = {
        sourceId, referredBy, programId, batchId,
        // A new batch renames the lead, unless the file gives it a different title of its own.
        title: lead ? (v.title && v.title !== lead.title ? v.title : batchChanged ? autoTitle : lead.title) : v.title || autoTitle,
        courseFee: money(courseFee), discountType: type, discountValue: money(value), finalFee: money(finalFee),
        expectedCloseDate: closeDate ?? lead?.expectedCloseDate ?? null, remarks: v.remarks || lead?.remarks || null, ownerId,
      };

      if (lead) {
        // Empty cells keep what is saved; close date and lost reason move only with a real status change.
        const moved = stage && stage.id !== lead.stageId ? stage : null;
        await db.update(leads).set({ ...values, ...(moved ? stageChange(moved, lead.lostReason) : {}), updatedAt: new Date() }).where(eq(leads.id, lead.id));
        if (moved) await logSystemActivity(lead.id, session.user.id, "Status changed", `${stageChangeNote(stages.find((s) => s.id === lead!.stageId)!.name, moved, lead.lostReason)} (import)`);
        const before = Number(lead.finalFee ?? lead.courseFee ?? 0);
        const after = Number(finalFee ?? courseFee ?? 0);
        if (before !== after) await logSystemActivity(lead.id, session.user.id, "Fee changed", `Final fee ${before} → ${after} (import)`);
        if (lead.ownerId !== ownerId) await logSystemActivity(lead.id, session.user.id, "Counsellor changed", `${await nameOf(lead.ownerId)} → ${await nameOf(ownerId)} (import)`);
        result.leadsUpdated++;
      } else {
        const [created] = await db.insert(leads).values({ ...values, ...stageChange(stage ?? firstOpen, null), learnerId }).returning({ id: leads.id });
        await logSystemActivity(created!.id, session.user.id, "Lead imported");
        await logSystemActivity(created!.id, session.user.id, "Counsellor assigned", await nameOf(ownerId));
        result.leadsCreated++;
      }
    } catch (e) {
      // Only our own messages reach the screen; a database error can carry internals.
      if (!(e instanceof ImportError)) console.error("Import row failed", line, e);
      result.failed.push({ row: line, reason: e instanceof ImportError ? e.message : "Could not import this row." });
    }
  }
  return result;
}
