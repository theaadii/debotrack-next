"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { colleges, leads, learners, quotes } from "@/db/schema";
import { requireSession, type Session } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { addedContacts, keysFor, splitList } from "@/lib/phone";
import { optional, optionalInt, tidy, str } from "@/lib/utils";
import { collegeErrors, learnerErrors } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { handEditedYear } from "@/lib/year-rollover";
import { bulkIds, patchId, type BulkResult } from "@/lib/list-params";
import { askAboutMatch, defaultOwner, fillBlankDetails, findCollegeByName, insertLearner, OWNER_PROBLEM, ownerAllowed, readPlace } from "@/server/learner-service";
import { learnerScope, ownedLearnerScope } from "@/server/scope";
import { lockLearnersThenLeads, moveLeadsWithLearner } from "@/server/lead-service";
import { setCollegeDegrees } from "@/server/colleges";
import { getLearner } from "@/server/learners";
import { isStale, STALE } from "@/server/version";
import { backToList, redirectWithError } from "@/server/flash";

function read(form: FormData) {
  return {
    name: tidy(str(form, "name")),
    phones: splitList(str(form, "phone")),
    emails: splitList(str(form, "email")),
    city: optional(form, "city"),
  };
}

export async function createLearnerAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to add learners." };
  const l = read(form);
  const fieldErrors = learnerErrors(l);
  const place = await readPlace(form, fieldErrors);
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: "Please fix the highlighted fields.", values: echo(form) };

  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? defaultOwner(session)) : defaultOwner(session);
  if (!(await ownerAllowed(ownerId, session.user.id))) return { fieldErrors: { owner_id: OWNER_PROBLEM }, error: "Please fix the highlighted fields.", values: echo(form) };

  const match = await askAboutMatch(form, l.phones, l.emails, {
    scope: learnerScope(session),
    merge: "Don't create another learner. Add what you typed to their blank details and new contacts.",
    separate: "Save a second learner with the same phone or email.",
  });
  if (match && "ask" in match) return match.ask;
  if (match) {
    await fillBlankDetails(match.mergeInto, { ...place, city: l.city, phones: l.phones, emails: l.emails }, true);
    revalidatePath("/learners");
    redirect(`/learners/${match.mergeInto}?saved=updated`);
  }
  const id = await insertLearner(db, { ...place, name: l.name, phones: l.phones, emails: l.emails, city: l.city, ownerId });
  revalidatePath("/learners");
  redirect(`/learners/${id}?saved=created`);
}

export async function updateLearnerAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to edit learners." };
  const [cur] = await db.select({ phones: learners.phones, emails: learners.emails, ownerId: learners.ownerId }).from(learners).where(and(eq(learners.id, id), learnerScope(session))).limit(1);
  if (!cur) return { error: "This learner no longer exists." };
  const l = read(form);
  const fieldErrors = learnerErrors(l);
  const place = await readPlace(form, fieldErrors);
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: "Please fix the highlighted fields.", values: echo(form) };

  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? null) : undefined;
  // Blank means unassigned, except when the saved counsellor can't be a counsellor (level 1 or 4+): someone else must be chosen.
  if (ownerId !== undefined && !(await ownerAllowed(ownerId ?? cur.ownerId, cur.ownerId))) return { fieldErrors: { owner_id: OWNER_PROBLEM }, error: "Please fix the highlighted fields.", values: echo(form) };

  // Combining two saved learners isn't possible yet, so editing only offers "keep separate".
  const added = addedContacts(l.phones, l.emails, cur);
  const match = await askAboutMatch(form, added.phones, added.emails, { scope: learnerScope(session), exceptId: id, separate: "Save it on this learner as well; both keep it." });
  if (match && "ask" in match) return match.ask;
  const refused = await db.transaction(async (tx) => {
    // Hold the row (before any of their leads: see lockLearnersThenLeads), then compare with what the form started from.
    await lockLearnersThenLeads(tx, [id]);
    const saved = await getLearner(session, id, tx);
    if (!saved) return "This learner no longer exists.";
    if (isStale(form, "learner", saved)) return STALE;
    await tx
      .update(learners)
      .set({ name: l.name, phones: l.phones, emails: l.emails, ...keysFor(l.phones, l.emails), ...place, ...(place.year !== null && place.year !== saved.year ? handEditedYear() : {}), city: l.city, ...(ownerId !== undefined ? { ownerId } : {}), updatedAt: new Date() })
      .where(eq(learners.id, id));
    // Their leads that were with the old counsellor go to the new one, so both lists agree.
    if (ownerId !== undefined) await moveLeadsWithLearner(tx, id, saved.ownerId, ownerId, session.user.id);
    return null;
  });
  if (refused) return { error: refused, values: echo(form) };
  revalidatePath("/learners");
  revalidatePath(`/learners/${id}`);
  if (ownerId !== undefined && ownerId !== cur.ownerId) { // their leads moved with them
    revalidatePath("/leads");
    revalidatePath("/dashboard");
  }
  redirect(`/learners/${id}?saved=updated`);
}

/**
 * A learner's leads (with their activities) and quotes are deleted with them, so for each: none, or the right to delete
 * them, and with "own" scope none may belong to another counsellor. Returns why not, or null.
 */
async function deleteBlocked(session: Session, ids: number[]): Promise<string | null> {
  const mine = ownedLearnerScope(session);
  if (mine) {
    const selected = await db.select({ ownerId: learners.ownerId }).from(learners).where(and(inArray(learners.id, ids), learnerScope(session)));
    if (selected.some((l) => l.ownerId !== session.user.id)) return "Only the counsellor who looks after a learner, or an administrator, can delete them.";
  }
  const [theirLeads, theirQuotes] = await Promise.all([
    db.select({ ownerId: leads.ownerId }).from(leads).where(inArray(leads.learnerId, ids)),
    db.select({ ownerId: quotes.ownerId }).from(quotes).where(inArray(quotes.learnerId, ids)),
  ]);
  for (const [what, rows, may] of [["leads", theirLeads, "leads.delete"], ["quotes", theirQuotes, "quotes.delete"]] as const) {
    if (rows.length === 0) continue;
    if (!session.can(may)) return `Their ${what} would be deleted too, and you don't have permission to delete ${what}.`;
    if (session.user.viewScope === "own" && rows.some((r) => r.ownerId !== session.user.id)) return `Some of their ${what} belong to another counsellor. Ask an administrator.`;
  }
  return null;
}

export async function deleteLearnerAction(id: number) {
  const session = await requireSession();
  if (!session.can("learners.manage")) redirect("/forbidden");
  const blocked = await deleteBlocked(session, [id]);
  if (blocked) await redirectWithError(`/learners/${id}`, blocked);
  await db.delete(learners).where(and(eq(learners.id, id), ownedLearnerScope(session)));
  revalidatePath("/learners");
  revalidatePath("/leads");
  revalidatePath("/quotes");
  redirect("/learners?saved=deleted");
}

// ---------------------------------------------------------------- colleges
function readCollege(form: FormData) {
  return { name: tidy(str(form, "name")), city: optional(form, "city") };
}
/** The degrees ticked in the form's "Map" popup, sent as "3,7,12" (empty when none). */
const readDegrees = (form: FormData) => bulkIds(str(form, "degree_ids").split(",").map(Number));

export async function createCollegeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to add colleges." };
  const c = readCollege(form);
  const ce = collegeErrors(c);
  if (Object.keys(ce).length) return { fieldErrors: ce, values: echo(form) };
  if (await findCollegeByName(c.name)) return { fieldErrors: { name: "This college is already saved." }, values: echo(form) };
  await db.transaction(async (tx) => {
    const [made] = await tx.insert(colleges).values(c).returning({ id: colleges.id });
    await setCollegeDegrees(tx, made!.id, readDegrees(form));
  });
  revalidatePath("/colleges");
  redirect("/colleges?saved=created");
}

export async function updateCollegeAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to edit colleges." };
  const c = readCollege(form);
  const ce = collegeErrors(c);
  if (Object.keys(ce).length) return { fieldErrors: ce, values: echo(form) };
  const same = await findCollegeByName(c.name);
  if (same && same !== id) return { fieldErrors: { name: "Another college already has this name." }, values: echo(form) };
  const [saved] = await db.select().from(colleges).where(eq(colleges.id, id)).limit(1);
  if (!saved) return { error: "This college no longer exists.", values: echo(form) };
  if (isStale(form, "college", saved)) return { error: STALE, values: echo(form) };
  await db.transaction(async (tx) => {
    await tx.update(colleges).set(c).where(eq(colleges.id, id));
    await setCollegeDegrees(tx, id, readDegrees(form));
  });
  revalidatePath("/colleges");
  revalidatePath(`/colleges/${id}`);
  redirect(`/colleges/${id}?saved=updated`);
}

export async function deleteCollegeAction(id: number) {
  const session = await requireSession();
  if (!session.can("learners.manage")) redirect("/forbidden");
  await db.delete(colleges).where(eq(colleges.id, id));
  revalidatePath("/colleges");
  revalidatePath("/learners");
  await backToList("/colleges", "deleted");
}

// ---------------------------------------------------------------- bulk (select mode on the Learners list)

export async function bulkDeleteLearnersAction(rawIds: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { ok: false, error: "You don't have permission to delete learners." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const blocked = await deleteBlocked(session, ids);
  if (blocked) return { ok: false, error: blocked };
  const gone = await db.delete(learners).where(and(inArray(learners.id, ids), ownedLearnerScope(session))).returning({ id: learners.id });
  revalidatePath("/learners");
  revalidatePath("/leads");
  revalidatePath("/quotes");
  revalidatePath("/dashboard");
  return { ok: true, count: gone.length };
}

/** Sets the same counsellor / college and year (students only) / city on many learners. Only the fields sent are changed. */
export async function bulkEditLearnersAction(rawIds: unknown, raw: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { ok: false, error: "You don't have permission to edit learners." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const ownerId = patchId(p.owner_id), collegeId = patchId(p.college_id);
  const year = p.year === undefined ? undefined : p.year === "" ? null : parseYear(String(p.year));
  const city = typeof p.city === "string" ? tidy(p.city).slice(0, 200) || undefined : undefined;
  if (Number.isNaN(ownerId) || Number.isNaN(collegeId) || (p.year !== undefined && p.year !== "" && year === null)) return { ok: false, error: "Some of the values aren't valid." };
  if (ownerId !== undefined && session.user.viewScope !== "all") return { ok: false, error: "You can't reassign learners." };
  if (ownerId && !(await ownerAllowed(ownerId))) return { ok: false, error: OWNER_PROBLEM };
  if (collegeId && !(await db.select({ id: colleges.id }).from(colleges).where(eq(colleges.id, collegeId)).limit(1))[0]) return { ok: false, error: "That college is no longer in the list." };

  const scope = and(inArray(learners.id, ids), learnerScope(session));
  const common: Partial<typeof learners.$inferInsert> = {};
  if (ownerId !== undefined) common.ownerId = ownerId;
  if (city !== undefined) common.city = city;
  // College and year belong to students only (working professionals have a company and years of experience instead).
  const study: Partial<typeof learners.$inferInsert> = {};
  if (collegeId !== undefined) study.collegeId = collegeId;
  if (year !== undefined) {
    study.year = year;
    if (year !== null) Object.assign(study, handEditedYear());
  }
  // Both updates or neither.
  const count = await db.transaction(async (tx) => {
    let n = 0;
    // Hold the learners in id order before anything is written (their leads are then locked in id order by moveLeadsWithLearner).
    await lockLearnersThenLeads(tx, ids);
    // Who looked after each learner before, so their leads can follow a new counsellor.
    const before = ownerId === undefined ? [] : await tx.select({ id: learners.id, ownerId: learners.ownerId }).from(learners).where(scope).orderBy(learners.id);
    if (Object.keys(common).length) n = (await tx.update(learners).set({ ...common, updatedAt: new Date() }).where(scope).returning({ id: learners.id })).length;
    if (Object.keys(study).length) n = Math.max(n, (await tx.update(learners).set({ ...study, updatedAt: new Date() }).where(and(scope, eq(learners.kind, "student"))).returning({ id: learners.id })).length);
    if (ownerId !== undefined) for (const l of before) await moveLeadsWithLearner(tx, l.id, l.ownerId, ownerId, session.user.id);
    return n;
  });
  revalidatePath("/learners");
  if (ownerId !== undefined) {
    revalidatePath("/leads");
    revalidatePath("/dashboard");
  }
  return { ok: true, count };
}
