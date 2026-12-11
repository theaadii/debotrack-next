"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, asc, eq, isNotNull, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activities, activityTypes, batches, followUpTitles, leads, learners, pipelineStages, programs, leadSources, quotes } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { computeFinalFee, courseFeeFor, discountProblem, type DiscountType } from "@/lib/fees";
import { addedContacts, keysFor, splitList } from "@/lib/phone";
import { formatDate, isReferral, istDayOf, optional, optionalInt, optionalNumber, parseDay, str, tidy } from "@/lib/utils";
import { dateProblem, learnerErrors, LIMITS, tooLong } from "@/lib/validate";
import { bulkIds, patchId, type BulkResult } from "@/lib/list-params";
import { askAboutMatch, defaultOwner, fillBlankDetails, insertLearner, OWNER_PROBLEM, ownerAllowed, readPlace } from "@/server/learner-service";
import { changeLead, insertLead, leadTitle, lockLearnersThenLeads, logSystemActivity, money, ownerNames } from "@/server/lead-service";
import { getLead } from "@/server/leads";
import { isStale, STALE } from "@/server/version";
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

/**
 * The part of the form about the enquiry itself, checked against the database. `saved`: editing a lead, so its course
 * fee stays as saved unless a different batch is picked (a later batch price change doesn't touch it).
 */
async function readEnquiry(form: FormData, errors: Errors, saved?: { batchId: number | null; courseFee: string | null; sourceId: number | null; referredBy: string | null }) {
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
  // With the source untouched, what was saved stays: renaming "Referral" in Settings must not wipe who referred them.
  const referredBy = isReferral(source?.name) ? optional(form, "referred_by") : saved && sourceId === saved.sourceId ? saved.referredBy : null;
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

  // Counsellors with "own" scope always own what they create; others may assign it. Nobody picked: the creator, but never someone who can't be a counsellor (then unassigned).
  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? defaultOwner(session)) : defaultOwner(session);
  if (!(await ownerAllowed(ownerId, session.user.id))) return { fieldErrors: { owner_id: OWNER_PROBLEM }, error: "Please fix the highlighted fields.", values: echo(form) };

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

  const leadId = await db.transaction(async (tx) => {
    let id = learnerId;
    // Either the person was shown who else has these contacts and chose, or nobody else has them: drop nothing typed.
    if (id) await fillBlankDetails(id, { ...place, city: learner.city, phones: learner.phones, emails: learner.emails }, true, tx);
    else id = await insertLearner(tx, { ...place, name: learner.name, phones: learner.phones, emails: learner.emails, city: learner.city, ownerId });

    const [{ name: savedName } = { name: learner.name }] = await tx.select({ name: learners.name }).from(learners).where(eq(learners.id, id)).limit(1);
    const lead = await insertLead(tx, {
      learnerId: id, stageId: firstStage.id, sourceId: enquiry.sourceId, referredBy: enquiry.referredBy,
      programId: enquiry.programId, batchId: enquiry.batchId, title: leadTitle(enquiry.programName, enquiry.batchName, savedName),
      courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
      expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks,
    }, { actorId: session.user.id, title: "Lead created" });
    if (savedName.trim().toLowerCase() !== learner.name.trim().toLowerCase()) {
      await logSystemActivity(lead, session.user.id, "Linked to an existing learner", `The phone or email matched ${savedName}. The name entered was "${learner.name}".`, tx);
    }
    return lead;
  });
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  redirect(`/leads/${leadId}?saved=created`);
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

  // Blank keeps the saved counsellor, which is refused when that person can't be a counsellor (level 1 or 4+): someone else must be chosen.
  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? current.ownerId) : current.ownerId;
  if (!(await ownerAllowed(ownerId, current.ownerId))) return { fieldErrors: { owner_id: OWNER_PROBLEM }, error: "Please fix the highlighted fields.", values: echo(form) };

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

  const refused = await db.transaction(async (tx) => {
    // Hold the learner(s) first (this one and the one it may move to), then the lead, then compare with what the form started from.
    await lockLearnersThenLeads(tx, [current.learnerId, learnerId], [id]);
    const saved = await getLead(session, id, tx);
    if (!saved) return "This lead no longer exists.";
    if (isStale(form, "lead", saved)) return STALE;

    if (match) {
      // Only the newly typed contacts go with the lead: the old learner's own numbers stay theirs.
      await fillBlankDetails(learnerId, { ...place, city: learner.city, ...added }, true, tx);
      await tx.update(activities).set({ learnerId }).where(eq(activities.leadId, id));
      await tx.update(quotes).set({ learnerId }).where(and(eq(quotes.leadId, id), eq(quotes.learnerId, saved.learnerId)));
      await logSystemActivity(id, session.user.id, "Linked to an existing learner", "Moved to the learner who already had this phone or email.", tx);
    } else {
      await tx
        .update(learners)
        .set({ name: learner.name, phones: learner.phones, emails: learner.emails, ...keysFor(learner.phones, learner.emails), ...place, city: learner.city, updatedAt: new Date() })
        .where(eq(learners.id, saved.learnerId));
    }
    await changeLead(tx, saved, {
      actorId: session.user.id,
      set: {
        learnerId, sourceId: enquiry.sourceId, referredBy: enquiry.referredBy, programId: enquiry.programId, batchId: enquiry.batchId,
        title: leadTitle(enquiry.programName, enquiry.batchName, learner.name),
        courseFee: money(enquiry.courseFee), discountType: enquiry.discountType, discountValue: money(enquiry.discountValue), finalFee: money(enquiry.finalFee),
        expectedCloseDate: enquiry.expectedCloseDate, ownerId, remarks: enquiry.remarks,
      },
    });
    return null;
  });
  if (refused) return { error: refused, values: echo(form) };

  revalidatePath("/leads");
  revalidatePath(`/leads/${id}`);
  revalidatePath("/learners");
  revalidatePath(`/learners/${learnerId}`);
  if (learnerId !== current.learnerId) revalidatePath(`/learners/${current.learnerId}`); // moved away from them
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
  await db.transaction((tx) => changeLead(tx, lead, { moveTo: stage, reason: why ?? lead.lostReason, actorId: session.user.id }));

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

/**
 * The title of a note or task: one of the Settings list, ticked for that form. One being edited may keep a title it already has that
 * was since removed or unticked. With nothing ticked there is nothing to choose: the activity type's name is the title.
 */
async function followUpTitle(form: FormData, kind: { name: string; hasDate: boolean }, current?: string): Promise<{ title: string } | { error: string }> {
  const given = str(form, "title");
  const listed = await db.select({ name: followUpTitles.name }).from(followUpTitles).where(eq(kind.hasDate ? followUpTitles.forTask : followUpTitles.forNote, true));
  if (listed.length === 0) return { title: given || current || kind.name }; // no title field is shown, so an edit keeps the title it has
  if (!given) return { error: "Choose a title." };
  if (given !== current && !listed.some((t) => t.name === given)) return { error: "Choose a title from the list." };
  return { title: given };
}

/** A lead has one open task at a time. */
async function hasOpenTask(leadId: number) {
  const [open] = await db.select({ id: activities.id }).from(activities)
    .where(and(eq(activities.leadId, leadId), eq(activities.type, "user"), isNotNull(activities.startsAt), eq(activities.done, false))).limit(1);
  return !!open;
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
  // ponytail: a check, not a database constraint (leads already holding two open tasks would break one); the button is disabled while saving.
  if (kind.hasDate && (await hasOpenTask(leadId))) return { error: "This lead already has an open task. Mark it done first.", values: echo(form) };
  const picked = await followUpTitle(form, kind);
  if ("error" in picked) return { fieldErrors: { title: picked.error }, values: echo(form) };
  const { title } = picked;
  if (!comment) return { fieldErrors: { comment: "Write the description." }, values: echo(form) };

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
  revalidatePath("/leads"); // the list's Follow up column
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/dashboard");
  return {};
}

/**
 * Edit a task (kind, day, title, description) or a note (title, description) a person logged. Done stays as it was; a system entry can't be edited.
 * Same checks as addActivityAction; the activity must belong to this lead.
 */
export async function updateActivityAction(leadId: number, activityId: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("activities.manage")) return { error: "You don't have permission to edit activities." };
  const lead = await getLead(session, leadId);
  if (!lead) return { error: "This lead no longer exists." };
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system") return { error: "This entry can't be edited." };

  const comment = optional(form, "comment");
  const lenErr = tooLong(comment, LIMITS.long, "The note") ?? tooLong(str(form, "title"), LIMITS.short, "The title");
  if (lenErr) return { error: lenErr, values: echo(form) };

  let set: Partial<typeof activities.$inferInsert>;
  if (!a.startsAt) {
    // A note: its title and text change (its kind stays).
    const picked = await followUpTitle(form, { name: a.title, hasDate: false }, a.title);
    if ("error" in picked) return { fieldErrors: { title: picked.error }, values: echo(form) };
    if (!comment) return { fieldErrors: { comment: "Write the description." }, values: echo(form) };
    set = { title: picked.title, comment };
  } else {
    const typeId = optionalInt(form, "type_id");
    const [kind] = typeId ? await db.select().from(activityTypes).where(eq(activityTypes.id, typeId)).limit(1) : [];
    if (!kind?.hasDate) return { fieldErrors: { type_id: "Choose what this is." }, values: echo(form) };
    const day = parseDay(optional(form, "starts_at"));
    if (!day) return { fieldErrors: { starts_at: "Choose the day it is planned for." }, values: echo(form) };
    const picked = await followUpTitle(form, kind, a.title);
    if ("error" in picked) return { fieldErrors: { title: picked.error }, values: echo(form) };
    if (!comment) return { fieldErrors: { comment: "Write the description." }, values: echo(form) };
    set = { typeId: kind.id, title: picked.title, comment, startsAt: new Date(`${day}T00:00:00+05:30`) };
  }

  await db.update(activities).set(set).where(eq(activities.id, activityId));
  await db.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/activities");
  revalidatePath("/dashboard");
  return {};
}

/**
 * Move an open follow-up to another day: the SAME row changes (never a new one), and a system entry in the lead's log says
 * "from -> to". Same date rules as addActivityAction (any real day, stored as IST midnight).
 */
export async function rescheduleActivityAction(leadId: number, activityId: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("activities.manage")) return { error: "You don't have permission to reschedule follow-ups." };
  if (!(await getLead(session, leadId))) return { error: "This lead no longer exists." };
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system" || !a.startsAt || a.done) return { error: "This follow-up can't be rescheduled." };

  const reason = optional(form, "reason");
  const lenErr = tooLong(reason, LIMITS.short, "The reason");
  if (lenErr) return { fieldErrors: { reason: lenErr }, values: echo(form) };
  const day = parseDay(optional(form, "starts_at"));
  if (!day) return { fieldErrors: { starts_at: "Choose the new day." }, values: echo(form) };
  if (day === istDayOf(a.startsAt)) return { fieldErrors: { starts_at: "Pick a different date." }, values: echo(form) };
  const to = new Date(`${day}T00:00:00+05:30`);

  const [kind] = a.typeId ? await db.select({ name: activityTypes.name }).from(activityTypes).where(eq(activityTypes.id, a.typeId)).limit(1) : [];
  await db.transaction(async (tx) => {
    await tx.update(activities).set({ startsAt: to }).where(eq(activities.id, activityId));
    await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
    await logSystemActivity(leadId, session.user.id, "Follow-up rescheduled", `${kind?.name ?? a.title} · ${formatDate(a.startsAt)} → ${formatDate(to)}${reason ? `\nReason: ${reason}` : ""}`, tx);
  });
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/activities");
  revalidatePath("/dashboard");
  return {};
}

export async function toggleActivityAction(activityId: number, leadId: number, done: boolean): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("activities.manage")) return { ok: false, error: "You don't have permission to update activities." };
  if (!(await getLead(session, leadId))) return { ok: false, error: "This lead no longer exists." };
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system" || !a.startsAt) return { ok: false, error: "This follow-up can't be changed." };
  if (done !== true && a.done && (await hasOpenTask(leadId))) return { ok: false, error: "This lead already has an open task. Mark it done first." };
  await db.update(activities).set({ done: done === true }).where(eq(activities.id, activityId));
  revalidatePath("/leads");
  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/activities");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** For a plain `<form action>` (which can't use the result): a refusal changes nothing, and the button is only shown to people who may. */
export async function toggleActivityFormAction(activityId: number, leadId: number, done: boolean): Promise<void> {
  await toggleActivityAction(activityId, leadId, done);
}

/**
 * Delete a note or a follow-up a person logged (never a system entry). Needs "Delete notes and follow-ups": the Super Admin has it,
 * anyone else only when it was ticked for their role. A system entry in the lead's log says what went, so the history stays honest.
 * For a plain `<form action>`: the button is only shown to people who may.
 */
export async function deleteActivityFormAction(activityId: number, leadId: number): Promise<void> {
  const session = await requireSession();
  if (!session.can("activities.delete")) redirect("/forbidden");
  if (!(await getLead(session, leadId))) return;
  const [a] = await db.select().from(activities).where(and(eq(activities.id, activityId), eq(activities.leadId, leadId))).limit(1);
  if (!a || a.type === "system") return;
  const planned = !!a.startsAt;
  // The log says what went, never a note's text (it may be what was wrong or private about it).
  const detail = planned ? `${a.title} · planned for ${formatDate(a.startsAt)}` : `Written ${formatDate(a.createdAt)}`;
  await db.transaction(async (tx) => {
    await tx.delete(activities).where(eq(activities.id, activityId));
    await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
    await logSystemActivity(leadId, session.user.id, planned ? "Follow-up deleted" : "Note deleted", detail, tx);
  });
  revalidatePath("/leads");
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
  if (ownerId && !(await ownerAllowed(ownerId))) return { ok: false, error: OWNER_PROBLEM };
  const [source] = sourceId ? await db.select({ name: leadSources.name }).from(leadSources).where(eq(leadSources.id, sourceId)).limit(1) : [];
  if (sourceId && !source) return { ok: false, error: "That source no longer exists." };
  if (isReferral(source?.name)) return { ok: false, error: "Referral needs the referrer's name on each lead. Set it one lead at a time." };
  const [batch] = batchId
    ? await db.select({ id: batches.id, name: batches.name, fee: batches.fee, programId: batches.programId, program: programs.name }).from(batches).innerJoin(programs, eq(programs.id, batches.programId)).where(eq(batches.id, batchId)).limit(1)
    : [];
  if (batchId && !batch) return { ok: false, error: "That batch no longer exists." };

  const rows = await db
    .select({ id: leads.id, learnerId: leads.learnerId, learner: learners.name, ownerId: leads.ownerId, stageId: leads.stageId, sourceId: leads.sourceId, discountType: leads.discountType, discountValue: leads.discountValue, finalFee: leads.finalFee, courseFee: leads.courseFee, batchId: leads.batchId })
    .from(leads)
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

  let changed = 0;
  await db.transaction(async (tx) => {
    // Learners first, then the leads (see lockLearnersThenLeads), before anything is written.
    await lockLearnersThenLeads(tx, rows.map((r) => r.learnerId), rows.map((r) => r.id));
    const names = await ownerNames(tx, [ownerId ?? null, ...rows.map((r) => r.ownerId)]);
    for (const r of rows) {
      const set: Partial<typeof leads.$inferInsert> = {};
      if (ownerId !== undefined) set.ownerId = ownerId;
      if (sourceId !== undefined && sourceId !== r.sourceId) Object.assign(set, { sourceId, referredBy: null });
      if (batch && r.batchId !== batch.id) Object.assign(set, { programId: batch.programId, batchId: batch.id, title: `${batch.program} · ${batch.name}` });
      if (repriced(r)) Object.assign(set, { courseFee: money(fee), finalFee: money(computeFinalFee(fee, r.discountType, r.discountValue === null ? null : Number(r.discountValue))) });
      if (await changeLead(tx, r, { set, moveTo: stage, reason: reason || null, actorId: session.user.id, note: " (bulk edit)", names })) changed++;
    }
  });
  revalidatePath("/leads");
  revalidatePath("/learners"); // a new counsellor on a lead moves the learner's too
  revalidatePath("/dashboard");
  return { ok: true, count: changed };
}
