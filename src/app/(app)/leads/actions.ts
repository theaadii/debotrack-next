"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, activityTypes, batches, leads, learners, pipelineStages, programs, leadSources, quotes, users } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { computeFinalFee, courseFeeFor, discountProblem, type DiscountType } from "@/lib/fees";
import { addedContacts, keysFor, splitList } from "@/lib/phone";
import { isReferral, optional, optionalInt, optionalNumber, parseDay, str, tidy } from "@/lib/utils";
import { dateProblem, learnerErrors, LIMITS, tooLong } from "@/lib/validate";
import { bulkIds, patchId, type BulkResult } from "@/lib/list-params";
import { askAboutMatch, fillBlankDetails, ownerAllowed, readPlace } from "@/server/learner-service";
import { getLead, logSystemActivity, stageChange, stageChangeNote } from "@/server/leads";
import { learnerScope, leadScope } from "@/server/scope";

type Errors = Record<string, string>;

function readLearner(form: FormData) {
  return {
    name: tidy(str(form, "name")),
    phones: splitList(str(form, "phone")),
    emails: splitList(str(form, "email")),
    city: optional(form, "city"),
  };
}

/** A user's name for the timeline ("Unassigned" for none). */
async function userName(id: number | null) {
  if (!id) return "Unassigned";
  const [u] = await db.select({ name: users.name }).from(users).where(eq(users.id, id)).limit(1);
  return u?.name ?? "Unassigned";
}

/**
 * The part of the form about the enquiry itself, checked against the database. `saved`: editing a lead, so its course
 * fee stays as saved unless a different batch is picked (a later batch price change doesn't touch it).
 */
async function readEnquiry(form: FormData, errors: Errors, saved?: { batchId: number | null; courseFee: string | null }) {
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
  const courseFee = courseFeeFor(
    saved && { batchId: saved.batchId, courseFee: saved.courseFee === null ? null : Number(saved.courseFee) },
    batch?.id ?? null,
    batch ? Number(batch.fee) : null,
  );

  const discountType = (optional(form, "discount_type") as DiscountType | null) ?? null;
  const discountValue = optionalNumber(form, "discount_value");
  if (str(form, "discount_value") && discountValue === null) errors.discount_value = "Enter the discount as a number.";
  const badDiscount = discountProblem(discountType, discountValue, courseFee);
  if (badDiscount) errors[badDiscount.field] = badDiscount.message;
  if (str(form, "fee_above")) errors.discount_value = "The final fee must be between 0 and the course fee.";

  const closeDate = optional(form, "expected_close_date");
  const closeProblem = closeDate ? dateProblem(closeDate) : null;
  if (closeProblem) errors.expected_close_date = closeProblem;
  const remarks = optional(form, "remarks");
  const remarksProblem = tooLong(remarks, LIMITS.long, "The remarks");
  if (remarksProblem) errors.remarks = remarksProblem;

  // A referral says who referred them; any other source keeps nothing here.
  const sourceId = optionalInt(form, "source_id");
  const [source] = sourceId ? await db.select({ name: leadSources.name }).from(leadSources).where(eq(leadSources.id, sourceId)).limit(1) : [];
  if (sourceId && !source) errors.source_id = "That source no longer exists. Choose another.";
  const referredBy = isReferral(source?.name) ? optional(form, "referred_by") : null;
  if (isReferral(source?.name) && !referredBy) errors.referred_by = "Enter who referred them.";
  const refLong = tooLong(referredBy, LIMITS.short, "The name");
  if (refLong) errors.referred_by = refLong;

  return {
    sourceId,
    referredBy,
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
  if (!(await ownerAllowed(ownerId, session.user.id))) return { fieldErrors: { owner_id: "That counsellor isn't active. Choose another." }, error: "Please fix the highlighted fields.", values: echo(form) };

  const [firstStage] = await db.select({ id: pipelineStages.id }).from(pipelineStages).where(eq(pipelineStages.kind, "open")).orderBy(asc(pipelineStages.sortOrder)).limit(1);
  if (!firstStage) return { error: "No pipeline stage is set up yet. Ask an administrator.", values: echo(form) };

  const scope = learnerScope(session);
  const [chosen] = existingId
    ? await db.select({ id: learners.id, phones: learners.phones, emails: learners.emails }).from(learners).where(and(eq(learners.id, existingId), scope)).limit(1)
    : [];

  let learnerId: number | null = chosen?.id ?? null;
  if (chosen) {
    const added = addedContacts(learner.phones, learner.emails, chosen);
    const match = await askAboutMatch(form, added.phones, added.emails, { scope, exceptId: chosen.id, separate: "Save it on this learner as well; both keep it." });
    if (match && "ask" in match) return match.ask;
  } else {
    const match = await askAboutMatch(form, learner.phones, learner.emails, {
      scope,
      merge: "Add this lead to them. Their saved details stay; blank ones are filled in.",
      separate: "Create a new learner for this lead.",
    });
    if (match && "ask" in match) return match.ask;
    learnerId = match?.mergeInto ?? null;
  }

  if (learnerId) {
    // Either the person was shown who else has these contacts and chose, or nobody else has them: drop nothing typed.
    await fillBlankDetails(learnerId, { ...place, city: learner.city, phones: learner.phones, emails: learner.emails }, true);
  } else {
    const [created] = await db
      .insert(learners)
      .values({ name: learner.name, phones: learner.phones, emails: learner.emails, ...keysFor(learner.phones, learner.emails), ...place, city: learner.city, ownerId })
      .returning({ id: learners.id });
    learnerId = created!.id;
  }

  const [{ name: learnerName } = { name: learner.name }] = await db.select({ name: learners.name }).from(learners).where(eq(learners.id, learnerId)).limit(1);
  const title = enquiry.batchName ? `${enquiry.programName} · ${enquiry.batchName}` : (enquiry.programName ?? `${learnerName} - Enquiry`);

  const [lead] = await db
    .insert(leads)
    .values({
      learnerId, stageId: firstStage.id, sourceId: enquiry.sourceId, referredBy: enquiry.referredBy,
      programId: enquiry.programId, batchId: enquiry.batchId, title,
      courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
      expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks,
    })
    .returning({ id: leads.id });

  await logSystemActivity(lead!.id, session.user.id, "Lead created");
  await logSystemActivity(lead!.id, session.user.id, "Counsellor assigned", await userName(ownerId));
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
  const enquiry = await readEnquiry(form, errors, current);
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: echo(form) };

  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? current.ownerId) : current.ownerId;
  if (!(await ownerAllowed(ownerId, current.ownerId))) return { fieldErrors: { owner_id: "That counsellor isn't active. Choose another." }, error: "Please fix the highlighted fields.", values: echo(form) };

  // A newly typed phone / email that another learner has: this lead may really be theirs, or the number is just shared.
  const added = addedContacts(learner.phones, learner.emails, current);
  const match = await askAboutMatch(form, added.phones, added.emails, {
    scope: learnerScope(session),
    exceptId: current.learnerId,
    merge: "Move this lead to them. Their saved details stay; blank ones are filled in.",
    separate: "Keep this lead where it is and save the number here as well.",
  });
  if (match && "ask" in match) return match.ask;
  const learnerId = match?.mergeInto ?? current.learnerId;

  // Only the newly typed contacts go with the lead: the old learner's own numbers stay theirs.
  if (match) {
    await fillBlankDetails(learnerId, { ...place, city: learner.city, ...added }, true);
  } else {
    await db
      .update(learners)
      .set({ name: learner.name, phones: learner.phones, emails: learner.emails, ...keysFor(learner.phones, learner.emails), ...place, city: learner.city, updatedAt: new Date() })
      .where(eq(learners.id, current.learnerId));
  }

  const title = enquiry.batchName ? `${enquiry.programName} · ${enquiry.batchName}` : (enquiry.programName ?? `${learner.name} - Enquiry`);
  await db.transaction(async (tx) => {
    if (match) {
      await tx.update(activities).set({ learnerId }).where(eq(activities.leadId, id));
      await tx.update(quotes).set({ learnerId }).where(and(eq(quotes.leadId, id), eq(quotes.learnerId, current.learnerId)));
    }
    await tx
    .update(leads)
    .set({
      learnerId, sourceId: enquiry.sourceId, referredBy: enquiry.referredBy, programId: enquiry.programId, batchId: enquiry.batchId, title,
      courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
      expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks, updatedAt: new Date(),
    })
    .where(eq(leads.id, id));
  });

  const before = Number(current.finalFee ?? current.courseFee ?? 0);
  const after = Number(enquiry.finalFee ?? enquiry.courseFee ?? 0);
  if (learnerId !== current.learnerId) await logSystemActivity(id, session.user.id, "Linked to an existing learner", "Moved to the learner who already had this phone or email.");
  if (before !== after) await logSystemActivity(id, session.user.id, "Fee changed", `Final fee ${before} → ${after}`);
  if (ownerId !== current.ownerId) await logSystemActivity(id, session.user.id, "Counsellor changed", `${current.owner ?? "Unassigned"} → ${await userName(ownerId)}`);

  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/dashboard");
  redirect(`/leads/${id}?saved=updated`);
}

/** Moves a lead to another status (the status dropdowns on the list, board and lead page). */
export async function changeStageAction(leadId: number, stageId: number, reason?: string): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("leads.edit")) return { ok: false, error: "You don't have permission to change the status." };
  const lead = await getLead(session, leadId);
  if (!lead) return { ok: false, error: "This lead no longer exists." };
  const [stage] = await db.select().from(pipelineStages).where(eq(pipelineStages.id, stageId)).limit(1);
  if (!stage) return { ok: false, error: "Unknown status." };
  if (stage.id === lead.stageId) return { ok: true };

  const why = reason?.trim().slice(0, 500) || null;
  if (stage.kind === "lost" && !(why ?? lead.lostReason)) return { ok: false, error: `Give a reason for “${stage.name}”.` };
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

  const typeId = optionalInt(form, "type_id");
  const [kind] = typeId ? await db.select().from(activityTypes).where(eq(activityTypes.id, typeId)).limit(1) : [];
  if (!kind) return { fieldErrors: { type_id: "Choose what this is." }, values: echo(form) };
  const comment = optional(form, "comment");
  const lenErr = tooLong(comment, LIMITS.long, "The note") ?? tooLong(str(form, "title"), LIMITS.short, "The title");
  if (lenErr) return { error: lenErr, values: echo(form) };
  const title = str(form, "title") || kind.name;
  // A kind without a date (a note) is only its text.
  if (!kind.hasDate && !comment) return { fieldErrors: { comment: "Write the note." }, values: echo(form) };

  // A follow-up is planned for a day (no time): stored as the start of that day in India Standard Time.
  const when = optional(form, "starts_at");
  const day = when ? parseDay(when) : null;
  const startsAt = day ? new Date(`${day}T00:00:00+05:30`) : null;
  if (when && !startsAt) return { fieldErrors: { starts_at: "Choose a date." }, values: echo(form) };
  if (kind.hasDate && !startsAt) return { fieldErrors: { starts_at: "Choose the day it is planned for." }, values: echo(form) };

  await db.insert(activities).values({
    leadId, learnerId: lead.learnerId, userId: session.user.id, type: "user", typeId: kind.id,
    title, comment, startsAt: kind.hasDate ? startsAt : null, endsAt: null, done: !kind.hasDate,
  });
  await db.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/dashboard");
  return {};
}

export async function toggleActivityAction(activityId: number, leadId: number, done: boolean) {
  const session = await requireSession();
  if (!session.can("activities.manage")) return;
  if (!(await getLead(session, leadId))) return;
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system" || !a.startsAt) return;
  await db.update(activities).set({ done: done === true }).where(eq(activities.id, activityId));
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/activities");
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

/** Sets the same status / counsellor / source / batch on many leads, all or nothing. Only the fields sent change. */
export async function bulkEditLeadsAction(rawIds: unknown, raw: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("leads.edit")) return { ok: false, error: "You don't have permission to edit leads." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stageId = patchId(p.stage_id), ownerId = patchId(p.owner_id), sourceId = patchId(p.source_id), batchId = patchId(p.batch_id);
  if ([stageId, ownerId, sourceId, batchId].some((v) => Number.isNaN(v))) return { ok: false, error: "Some of the values aren't valid." };
  const reason = typeof p.lost_reason === "string" ? p.lost_reason.trim().slice(0, 500) : "";

  if (stageId === null || batchId === null) return { ok: false, error: "Choose a status and a batch from the list." };
  const [stage] = stageId ? await db.select().from(pipelineStages).where(eq(pipelineStages.id, stageId)).limit(1) : [];
  if (stageId && !stage) return { ok: false, error: "That status no longer exists." };
  if (stage?.kind === "lost" && !reason) return { ok: false, error: `Give a reason for “${stage.name}”.` };
  if (ownerId !== undefined && session.user.viewScope !== "all") return { ok: false, error: "You can't reassign leads." };
  if (ownerId && !(await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), eq(users.active, true))).limit(1))[0]) return { ok: false, error: "That counsellor isn't active." };
  const [source] = sourceId ? await db.select({ name: leadSources.name }).from(leadSources).where(eq(leadSources.id, sourceId)).limit(1) : [];
  if (sourceId && !source) return { ok: false, error: "That source no longer exists." };
  if (isReferral(source?.name)) return { ok: false, error: "Referral needs the referrer's name on each lead. Set it one lead at a time." };
  const [batch] = batchId
    ? await db.select({ id: batches.id, name: batches.name, fee: batches.fee, programId: batches.programId, program: programs.name }).from(batches).innerJoin(programs, eq(programs.id, batches.programId)).where(eq(batches.id, batchId)).limit(1)
    : [];
  if (batchId && !batch) return { ok: false, error: "That batch no longer exists." };

  const rows = await db
    .select({ id: leads.id, learner: learners.name, ownerId: leads.ownerId, stageId: leads.stageId, stage: pipelineStages.name, discountType: leads.discountType, discountValue: leads.discountValue, finalFee: leads.finalFee, courseFee: leads.courseFee, batchId: leads.batchId })
    .from(leads)
    .innerJoin(pipelineStages, eq(pipelineStages.id, leads.stageId))
    .innerJoin(learners, eq(learners.id, leads.learnerId))
    .where(and(inArray(leads.id, ids), leadScope(session)));

  // As when editing one lead: the fee changes only with a different batch (or if none was saved), and the discount must fit it.
  const fee = batch ? Number(batch.fee) : null;
  const repriced = (r: (typeof rows)[number]) => !!batch && (r.batchId !== batch.id || r.courseFee === null);
  const tooBig = rows.filter((r) => repriced(r) && discountProblem(r.discountType, Number(r.discountValue ?? 0), fee));
  if (tooBig.length) {
    const names = tooBig.map((r) => r.learner).slice(0, 3).join(", ") + (tooBig.length > 3 ? ` and ${tooBig.length - 3} more` : "");
    return { ok: false, error: `${names}: the fixed discount is more than the new batch fee. Change their discount first.` };
  }

  const names = new Map((await db.select({ id: users.id, name: users.name }).from(users)).map((u) => [u.id, u.name]));
  const nameOf = (id: number | null) => (id && names.get(id)) || "Unassigned";
  let changed = 0;
  await db.transaction(async (tx) => {
    for (const r of rows) {
      const set: Partial<typeof leads.$inferInsert> = {};
      if (ownerId !== undefined) set.ownerId = ownerId;
      if (sourceId !== undefined) Object.assign(set, { sourceId, referredBy: null });
      if (batch && r.batchId !== batch.id) Object.assign(set, { programId: batch.programId, batchId: batch.id, title: `${batch.program} · ${batch.name}` });
      if (repriced(r)) Object.assign(set, { courseFee: money(fee), finalFee: money(computeFinalFee(fee, r.discountType, r.discountValue === null ? null : Number(r.discountValue))) });
      const moved = stage && stage.id !== r.stageId ? stage : null;
      if (moved) Object.assign(set, stageChange(moved, reason || null));
      if (Object.keys(set).length === 0) continue;
      await tx.update(leads).set({ ...set, updatedAt: new Date() }).where(eq(leads.id, r.id));
      changed++;
      if (moved) await logSystemActivity(r.id, session.user.id, "Status changed", `${stageChangeNote(r.stage, moved, reason || null)} (bulk edit)`, tx);
      const before = Number(r.finalFee ?? r.courseFee ?? 0);
      const after = Number(set.finalFee ?? set.courseFee ?? before);
      if (before !== after) await logSystemActivity(r.id, session.user.id, "Fee changed", `Final fee ${before} → ${after} (bulk edit)`, tx);
      if (ownerId !== undefined && ownerId !== r.ownerId) await logSystemActivity(r.id, session.user.id, "Counsellor changed", `${nameOf(r.ownerId)} → ${nameOf(ownerId)} (bulk edit)`, tx);
    }
  });
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { ok: true, count: changed };
}
