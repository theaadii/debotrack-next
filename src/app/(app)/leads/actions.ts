"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, batches, leads, learners, pipelineStages, programs, leadSources, leadTypes, users } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { computeFinalFee, type DiscountType } from "@/lib/fees";
import { keysFor, splitList } from "@/lib/phone";
import { optional, optionalInt, optionalNumber, str, tidy } from "@/lib/utils";
import { dateProblem, learnerErrors, LIMITS, tooLong } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { bulkIds, patchId, type BulkResult } from "@/lib/list-params";
import { fillBlankDetails, findExistingLearner, readPlace } from "@/server/learner-service";
import { getLead, logSystemActivity, stageChange, stageChangeNote } from "@/server/leads";
import { learnerScope, leadScope } from "@/server/scope";

type Errors = Record<string, string>;

function readLearner(form: FormData) {
  return {
    name: tidy(str(form, "name")),
    phones: splitList(str(form, "phone")),
    emails: splitList(str(form, "email")),
    branch: optional(form, "branch"),
    year: parseYear(str(form, "year")),
    city: optional(form, "city"),
    qualification: optional(form, "qualification"),
  };
}

/** The part of the form about the enquiry itself, checked against the database. */
async function readEnquiry(form: FormData, errors: Errors) {
  const programId = optionalInt(form, "program_id");
  const batchId = optionalInt(form, "batch_id");

  let batch: { id: number; programId: number; name: string; fee: string } | undefined;
  if (batchId) {
    [batch] = await db.select({ id: batches.id, programId: batches.programId, name: batches.name, fee: batches.fee }).from(batches).where(eq(batches.id, batchId)).limit(1);
    if (!batch) errors.batch_id = "Choose a batch from the list.";
  }
  if (batch && programId && batch.programId !== programId) errors.batch_id = "That batch belongs to a different program.";

  const effectiveProgramId = batch?.programId ?? programId;
  let programName: string | null = null;
  if (effectiveProgramId) {
    const [p] = await db.select({ name: programs.name }).from(programs).where(eq(programs.id, effectiveProgramId)).limit(1);
    programName = p?.name ?? null;
    if (!p) errors.program_id = "Choose a program from the list.";
  }

  // The course fee always comes from the batch — it is shown for reference and never typed in.
  const courseFee = batch ? Number(batch.fee) : null;

  const discountType = (optional(form, "discount_type") as DiscountType | null) ?? null;
  const discountValue = optionalNumber(form, "discount_value");
  if (discountType && discountType !== "percent" && discountType !== "fixed") errors.discount_type = "Choose percent or fixed amount.";
  if (discountValue !== null && discountValue < 0) errors.discount_value = "The discount cannot be negative.";
  if (discountValue && !discountType) errors.discount_type = "Choose how the discount is given.";
  if (discountType === "percent" && discountValue !== null && discountValue >= 100) errors.discount_value = "A discount must be less than 100%.";
  if (discountType === "fixed" && discountValue !== null && courseFee !== null && discountValue >= courseFee && courseFee > 0) errors.discount_value = "The discount must be less than the course fee.";

  const closeDate = optional(form, "expected_close_date");
  const closeProblem = closeDate ? dateProblem(closeDate) : null;
  if (closeProblem) errors.expected_close_date = closeProblem;
  const remarks = optional(form, "remarks");
  const remarksProblem = tooLong(remarks, LIMITS.long, "The remarks");
  if (remarksProblem) errors.remarks = remarksProblem;

  return {
    sourceId: optionalInt(form, "source_id"),
    typeId: optionalInt(form, "type_id"),
    programId: effectiveProgramId,
    batchId: batch?.id ?? null,
    batchName: batch?.name ?? null,
    programName,
    courseFee,
    discountType: discountValue && discountType ? discountType : null,
    discountValue: discountValue && discountType ? discountValue : null,
    finalFee: computeFinalFee(courseFee, discountValue && discountType ? discountType : null, discountValue),
    expectedCloseDate: closeDate,
    remarks,
  };
}

const money = (n: number | null) => (n === null ? null : n.toFixed(2));

export async function createLeadAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("leads.create")) return { error: "You don't have permission to create leads." };

  const errors: Errors = {};
  const learner = readLearner(form);
  const existingId = optionalInt(form, "learner_id");
  Object.assign(errors, learnerErrors(learner));
  const place = await readPlace(form, errors);
  const enquiry = await readEnquiry(form, errors);
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: echo(form) };

  // Counsellors with "own" scope always own what they create; others may assign it.
  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? session.user.id) : session.user.id;

  const scope = learnerScope(session);

  let learnerId: number | null = null;
  if (existingId) {
    const [own] = await db.select({ id: learners.id }).from(learners).where(and(eq(learners.id, existingId), scope)).limit(1);
    learnerId = own?.id ?? null;
  }
  learnerId ??= await findExistingLearner(learner.phones, learner.emails, scope);

  if (learnerId) {
    await fillBlankDetails(learnerId, { collegeId: place.collegeId, company: place.company, branch: learner.branch, year: learner.year, city: learner.city, qualification: learner.qualification });
  } else {
    const [created] = await db
      .insert(learners)
      .values({ name: learner.name, phones: learner.phones, emails: learner.emails, ...keysFor(learner.phones, learner.emails), ...place, branch: learner.branch, year: learner.year, city: learner.city, qualification: learner.qualification, ownerId })
      .returning({ id: learners.id });
    learnerId = created!.id;
  }

  const [firstStage] = await db.select({ id: pipelineStages.id }).from(pipelineStages).where(eq(pipelineStages.kind, "open")).orderBy(asc(pipelineStages.sortOrder)).limit(1);
  const [firstType] = await db.select({ id: leadTypes.id }).from(leadTypes).orderBy(asc(leadTypes.id)).limit(1);
  if (!firstStage) return { error: "No pipeline stage is set up yet. Ask an administrator.", values: echo(form) };

  const [{ name: learnerName } = { name: learner.name }] = await db.select({ name: learners.name }).from(learners).where(eq(learners.id, learnerId)).limit(1);
  const title = enquiry.batchName ? `${enquiry.programName} · ${enquiry.batchName}` : (enquiry.programName ?? `${learnerName} - Enquiry`);

  const [lead] = await db
    .insert(leads)
    .values({
      learnerId, stageId: firstStage.id, sourceId: enquiry.sourceId, typeId: enquiry.typeId ?? firstType?.id ?? null,
      programId: enquiry.programId, batchId: enquiry.batchId, title,
      courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
      expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks,
    })
    .returning({ id: leads.id });

  await logSystemActivity(lead!.id, session.user.id, "Lead created");
  if (learnerName.trim().toLowerCase() !== learner.name.trim().toLowerCase()) {
    await logSystemActivity(lead!.id, session.user.id, "Linked to an existing learner", `The phone or email matched ${learnerName}. The name entered was "${learner.name}".`);
  }
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  redirect(`/leads/${lead!.id}?saved=created`);
}

export async function updateLeadAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("leads.edit")) return { error: "You don't have permission to edit leads." };
  const current = await getLead(session, id);
  if (!current) return { error: "This lead no longer exists." };

  const errors: Errors = {};
  const learner = readLearner(form);
  Object.assign(errors, learnerErrors(learner));
  const place = await readPlace(form, errors);
  const enquiry = await readEnquiry(form, errors);
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: echo(form) };


  // A phone / email that belongs to a different learner means this enquiry is really theirs: link to them
  // instead of copying the number onto this learner (which would leave two learners with the same phone).
  const other = await findExistingLearner(learner.phones, learner.emails, undefined, current.learnerId);
  let learnerId = current.learnerId;
  if (other) {
    const [target] = await db.select({ id: learners.id }).from(learners).where(and(eq(learners.id, other), learnerScope(session))).limit(1);
    if (!target) return { fieldErrors: { phone: "Another learner already has this phone or email." }, error: "Please fix the highlighted fields.", values: echo(form) };
    learnerId = target.id;
    await fillBlankDetails(learnerId, { collegeId: place.collegeId, company: place.company, branch: learner.branch, year: learner.year, city: learner.city, qualification: learner.qualification });
    await db.update(activities).set({ learnerId }).where(eq(activities.leadId, id));
  } else {
    await db
      .update(learners)
      .set({ name: learner.name, phones: learner.phones, emails: learner.emails, ...keysFor(learner.phones, learner.emails), ...place, branch: learner.branch, year: learner.year, city: learner.city, qualification: learner.qualification, updatedAt: new Date() })
      .where(eq(learners.id, current.learnerId));
  }

  const title = enquiry.batchName ? `${enquiry.programName} · ${enquiry.batchName}` : (enquiry.programName ?? `${learner.name} - Enquiry`);
  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? current.ownerId) : current.ownerId;

  await db
    .update(leads)
    .set({
      learnerId, sourceId: enquiry.sourceId, typeId: enquiry.typeId, programId: enquiry.programId, batchId: enquiry.batchId, title,
      courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
      expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks, updatedAt: new Date(),
    })
    .where(eq(leads.id, id));

  const before = Number(current.finalFee ?? current.courseFee ?? 0);
  const after = Number(enquiry.finalFee ?? enquiry.courseFee ?? 0);
  if (learnerId !== current.learnerId) await logSystemActivity(id, session.user.id, "Linked to an existing learner", "The phone or email already belonged to another learner.");
  if (before !== after) await logSystemActivity(id, session.user.id, "Fee changed", `Final fee ${before} → ${after}`);

  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/dashboard");
  redirect(`/leads/${id}?saved=updated`);
}

/** Moves an enquiry to another stage (used by the status dropdowns and the stage bar). */
export async function changeStageAction(leadId: number, stageId: number, reason?: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("leads.edit")) return { ok: false, error: "You don't have permission to change the status." };
  const lead = await getLead(session, leadId);
  if (!lead) return { ok: false, error: "This lead no longer exists." };
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.id, stageId)).limit(1);
  if (!stage) return { ok: false, error: "Unknown status." };
  if (stage.id === lead.stageId) return { ok: true };

  const why = reason?.trim().slice(0, 500) || null;
  await db.update(leads).set({ ...stageChange(stage, why ?? lead.lostReason), updatedAt: new Date() }).where(eq(leads.id, leadId));
  await logSystemActivity(leadId, session.user.id, "Status changed", stageChangeNote(lead.stage, stage, why));

  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function deleteLeadAction(leadId: number) {
  const session = await requireSession();
  if (!session.can("leads.delete")) redirect("/forbidden");
  const lead = await getLead(session, leadId);
  if (lead) await db.delete(leads).where(and(eq(leads.id, leadId), leadScope(session)));
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  redirect("/leads?saved=deleted");
}

export async function addActivityAction(leadId: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("activities.manage")) return { error: "You don't have permission to log activities." };
  const lead = await getLead(session, leadId);
  if (!lead) return { error: "This lead no longer exists." };

  const type = str(form, "type");
  if (!["note", "call", "meeting", "task"].includes(type)) return { error: "Choose the kind of activity.", values: echo(form) };
  const comment = optional(form, "comment");
  const lenErr = tooLong(comment, LIMITS.long, "The note") ?? tooLong(str(form, "title"), LIMITS.short, "The title");
  if (lenErr) return { error: lenErr, values: echo(form) };
  const title = str(form, "title") || (type === "note" ? "Note" : type[0]!.toUpperCase() + type.slice(1));
  if (type === "note" && !comment) return { fieldErrors: { comment: "Write the note." }, values: echo(form) };

  // The browser sends a local date-time (no zone); the team works in India Standard Time.
  const when = optional(form, "starts_at");
  const startsAt = when ? new Date(`${when}:00+05:30`) : null;
  if (startsAt && Number.isNaN(startsAt.getTime())) return { fieldErrors: { starts_at: "Enter a valid date and time." }, values: echo(form) };
  if (type !== "note" && !startsAt) return { fieldErrors: { starts_at: "Choose when it is planned." }, values: echo(form) };

  await db.insert(activities).values({
    leadId, learnerId: lead.learnerId, userId: session.user.id, type: type as "note" | "call" | "meeting" | "task",
    title, comment, startsAt, endsAt: null, done: type === "note",
  });
  await db.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/dashboard");
  return {};
}

export async function toggleActivityAction(activityId: number, leadId: number) {
  const session = await requireSession();
  if (!session.can("activities.manage")) return;
  if (!(await getLead(session, leadId))) return;
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system" || a.type === "note") return;
  await db.update(activities).set({ done: !a.done }).where(eq(activities.id, activityId));
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/dashboard");
}

// ---------------------------------------------------------------- bulk (select mode on the Leads list)
export async function bulkDeleteLeadsAction(rawIds: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("leads.delete")) return { ok: false, error: "You don't have permission to delete leads." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const gone = await db.delete(leads).where(and(inArray(leads.id, ids), leadScope(session))).returning({ id: leads.id });
  revalidatePath("/leads");
  revalidatePath("/quotes");
  revalidatePath("/dashboard");
  return { ok: true, count: gone.length };
}

/** Sets the same status / counsellor / source / type / batch on many leads, all or nothing. Only the fields sent change. */
export async function bulkEditLeadsAction(rawIds: unknown, raw: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("leads.edit")) return { ok: false, error: "You don't have permission to edit leads." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stageId = patchId(p.stage_id), ownerId = patchId(p.owner_id), sourceId = patchId(p.source_id), typeId = patchId(p.type_id), batchId = patchId(p.batch_id);
  if ([stageId, ownerId, sourceId, typeId, batchId].some((v) => Number.isNaN(v))) return { ok: false, error: "Some of the values aren't valid." };
  const reason = typeof p.lost_reason === "string" ? p.lost_reason.trim().slice(0, 500) : "";

  if (stageId === null || batchId === null) return { ok: false, error: "Choose a status and a batch from the list." };
  const [stage] = stageId ? await db.select().from(pipelineStages).where(eq(pipelineStages.id, stageId)).limit(1) : [];
  if (stageId && !stage) return { ok: false, error: "That status no longer exists." };
  if (stage?.kind === "lost" && !reason) return { ok: false, error: `Give a reason for “${stage.name}”.` };
  if (ownerId !== undefined && session.user.viewScope !== "all") return { ok: false, error: "You can't reassign leads." };
  if (ownerId && !(await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), eq(users.active, true))).limit(1))[0]) return { ok: false, error: "That counsellor isn't active." };
  if (sourceId && !(await db.select({ id: leadSources.id }).from(leadSources).where(eq(leadSources.id, sourceId)).limit(1))[0]) return { ok: false, error: "That source no longer exists." };
  if (typeId && !(await db.select({ id: leadTypes.id }).from(leadTypes).where(eq(leadTypes.id, typeId)).limit(1))[0]) return { ok: false, error: "That lead type no longer exists." };
  const [batch] = batchId
    ? await db.select({ id: batches.id, name: batches.name, fee: batches.fee, programId: batches.programId, program: programs.name }).from(batches).innerJoin(programs, eq(programs.id, batches.programId)).where(eq(batches.id, batchId)).limit(1)
    : [];
  if (batchId && !batch) return { ok: false, error: "That batch no longer exists." };

  const rows = await db
    .select({ id: leads.id, learner: learners.name, stageId: leads.stageId, stage: pipelineStages.name, discountType: leads.discountType, discountValue: leads.discountValue, finalFee: leads.finalFee, courseFee: leads.courseFee })
    .from(leads)
    .innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .innerJoin(learners, eq(learners.id, leads.learnerId))
    .where(and(inArray(leads.id, ids), leadScope(session)));

  // Same rule as editing one lead: a fixed discount must stay below the course fee (otherwise the fee would become 0).
  const fee = batch ? Number(batch.fee) : null;
  const tooBig = fee === null ? [] : rows.filter((r) => r.discountType === "fixed" && fee > 0 && Number(r.discountValue ?? 0) >= fee);
  if (tooBig.length) {
    const names = tooBig.map((r) => r.learner).slice(0, 3).join(", ") + (tooBig.length > 3 ? ` and ${tooBig.length - 3} more` : "");
    return { ok: false, error: `${names}: the fixed discount is more than the new batch fee. Change their discount first.` };
  }

  let changed = 0;
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const set: Partial<typeof leads.$inferInsert> = {};
      if (ownerId !== undefined) set.ownerId = ownerId;
      if (sourceId !== undefined) set.sourceId = sourceId;
      if (typeId !== undefined) set.typeId = typeId;
      if (batch && fee !== null) {
        Object.assign(set, {
          programId: batch.programId, batchId: batch.id, title: `${batch.program} · ${batch.name}`,
          courseFee: money(fee), finalFee: money(computeFinalFee(fee, r.discountType, r.discountValue === null ? null : Number(r.discountValue))),
        });
      }
      const moved = stage && stage.id !== r.stageId ? stage : null;
      if (moved) Object.assign(set, stageChange(moved, reason || null));
      if (Object.keys(set).length === 0) continue;
      await tx.update(leads).set({ ...set, updatedAt: new Date() }).where(eq(leads.id, r.id));
      changed++;
      if (moved) await logSystemActivity(r.id, session.user.id, "Status changed", `${stageChangeNote(r.stage, moved, reason || null)} (bulk edit)`, tx);
      const before = Number(r.finalFee ?? r.courseFee ?? 0);
      const after = Number(set.finalFee ?? set.courseFee ?? before);
      if (before !== after) await logSystemActivity(r.id, session.user.id, "Fee changed", `Final fee ${before} → ${after} (bulk edit)`, tx);
    }
  });
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { ok: true, count: changed };
}
