"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { colleges, leads, learners, users } from "@/db/schema";
import { requireSession, type Session } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { keysFor, splitList } from "@/lib/phone";
import { optional, optionalInt, tidy, str } from "@/lib/utils";
import { collegeErrors, learnerErrors } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { bulkIds, patchId, type BulkResult } from "@/lib/list-params";
import { findCollegeByName, findExistingLearner, ownerAllowed, readPlace } from "@/server/learner-service";
import { learnerScope } from "@/server/scope";
import { redirectWithError } from "@/server/flash";

function read(form: FormData) {
  return {
    name: tidy(str(form, "name")),
    phones: splitList(str(form, "phone")),
    emails: splitList(str(form, "email")),
    city: optional(form, "city"),
  };
}

function check(l: ReturnType<typeof read>) {
  return learnerErrors(l);
}

export async function createLearnerAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to add learners." };
  const l = read(form);
  const fieldErrors = check(l);
  const place = await readPlace(form, fieldErrors);
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: "Please fix the highlighted fields.", values: echo(form) };

  const dup = await findExistingLearner(l.phones, l.emails, learnerScope(session));
  if (dup) return { error: "A learner with this phone or email already exists.", fieldErrors: { phone: "Already saved — open that learner instead." }, values: echo(form) };

  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? session.user.id) : session.user.id;
  if (!(await ownerAllowed(ownerId, session.user.id))) return { fieldErrors: { owner_id: "That counsellor isn't active. Choose another." }, error: "Please fix the highlighted fields.", values: echo(form) };
  const [row] = await db
    .insert(learners)
    .values({ name: l.name, phones: l.phones, emails: l.emails, ...keysFor(l.phones, l.emails), ...place, city: l.city, ownerId })
    .returning({ id: learners.id });
  revalidatePath("/learners");
  redirect(`/learners/${row!.id}?saved=created`);
}

export async function updateLearnerAction(id: number, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to edit learners." };
  const [cur] = await db.select({ id: learners.id }).from(learners).where(and(eq(learners.id, id), learnerScope(session))).limit(1);
  if (!cur) return { error: "This learner no longer exists." };
  const l = read(form);
  const fieldErrors = check(l);
  const place = await readPlace(form, fieldErrors);
  if (Object.keys(fieldErrors).length) return { fieldErrors, error: "Please fix the highlighted fields.", values: echo(form) };

  const dup = await findExistingLearner(l.phones, l.emails);
  if (dup && dup !== id) return { error: "Another learner already has this phone or email.", fieldErrors: { phone: "Already used by another learner." }, values: echo(form) };

  const ownerId = session.user.viewScope === "all" ? (optionalInt(form, "owner_id") ?? null) : undefined;
  const [saved] = await db.select({ ownerId: learners.ownerId }).from(learners).where(eq(learners.id, id)).limit(1);
  if (ownerId !== undefined && !(await ownerAllowed(ownerId, saved?.ownerId))) return { fieldErrors: { owner_id: "That counsellor isn't active. Choose another." }, error: "Please fix the highlighted fields.", values: echo(form) };
  await db
    .update(learners)
    .set({ name: l.name, phones: l.phones, emails: l.emails, ...keysFor(l.phones, l.emails), ...place, city: l.city, ...(ownerId !== undefined ? { ownerId } : {}), updatedAt: new Date() })
    .where(eq(learners.id, id));
  revalidatePath("/learners");
  revalidatePath(`/learners/${id}`);
  redirect(`/learners/${id}?saved=updated`);
}

/**
 * A learner's leads (and their activities) are deleted with them, so: no leads, or the right to delete leads, and with
 * "own" scope none of those leads may belong to another counsellor. Returns why not, or null.
 */
async function leadsBlockDelete(session: Session, ids: number[]): Promise<string | null> {
  const owned = await db.select({ ownerId: leads.ownerId }).from(leads).where(inArray(leads.learnerId, ids));
  if (owned.length === 0) return null;
  if (!session.can("leads.delete")) return "Their leads would be deleted too, and you don't have permission to delete leads.";
  if (session.user.viewScope === "own" && owned.some((l) => l.ownerId !== session.user.id)) return "Some of their leads belong to another counsellor. Ask an administrator.";
  return null;
}

export async function deleteLearnerAction(id: number) {
  const session = await requireSession();
  if (!session.can("learners.manage")) redirect("/forbidden");
  const blocked = await leadsBlockDelete(session, [id]);
  if (blocked) await redirectWithError(`/learners/${id}`, blocked);
  await db.delete(learners).where(and(eq(learners.id, id), learnerScope(session)));
  revalidatePath("/learners");
  revalidatePath("/leads");
  revalidatePath("/quotes");
  redirect("/learners?saved=deleted");
}

// ---------------------------------------------------------------- colleges
function readCollege(form: FormData) {
  return { name: tidy(str(form, "name")), city: optional(form, "city"), website: optional(form, "website") };
}

export async function createCollegeAction(_prev: FormState, form: FormData): Promise<FormState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to add colleges." };
  const c = readCollege(form);
  const ce = collegeErrors(c);
  if (Object.keys(ce).length) return { fieldErrors: ce, values: echo(form) };
  if (await findCollegeByName(c.name)) return { fieldErrors: { name: "This college is already saved." }, values: echo(form) };
  await db.insert(colleges).values(c);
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
  await db.update(colleges).set(c).where(eq(colleges.id, id));
  revalidatePath("/colleges");
  redirect("/colleges?saved=updated");
}

export async function deleteCollegeAction(id: number) {
  const session = await requireSession();
  if (!session.can("learners.manage")) redirect("/forbidden");
  await db.delete(colleges).where(eq(colleges.id, id));
  revalidatePath("/colleges");
  revalidatePath("/learners");
  redirect("/colleges?saved=deleted");
}

// ---------------------------------------------------------------- bulk (select mode on the Learners list)

export async function bulkDeleteLearnersAction(rawIds: unknown): Promise<BulkResult> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { ok: false, error: "You don't have permission to delete learners." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const blocked = await leadsBlockDelete(session, ids);
  if (blocked) return { ok: false, error: blocked };
  const gone = await db.delete(learners).where(and(inArray(learners.id, ids), learnerScope(session))).returning({ id: learners.id });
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
  if (ownerId && !(await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), eq(users.active, true))).limit(1))[0]) return { ok: false, error: "That counsellor isn't active." };
  if (collegeId && !(await db.select({ id: colleges.id }).from(colleges).where(eq(colleges.id, collegeId)).limit(1))[0]) return { ok: false, error: "That college is no longer in the list." };

  const scope = and(inArray(learners.id, ids), learnerScope(session));
  const common: Partial<typeof learners.$inferInsert> = {};
  if (ownerId !== undefined) common.ownerId = ownerId;
  if (city !== undefined) common.city = city;
  // College and year belong to students only (working professionals have a company and years of experience instead).
  const study: Partial<typeof learners.$inferInsert> = {};
  if (collegeId !== undefined) study.collegeId = collegeId;
  if (year !== undefined) study.year = year;
  // Both updates or neither.
  const count = await db.transaction(async (tx) => {
    let n = 0;
    if (Object.keys(common).length) n = (await tx.update(learners).set({ ...common, updatedAt: new Date() }).where(scope).returning({ id: learners.id })).length;
    if (Object.keys(study).length) n = Math.max(n, (await tx.update(learners).set({ ...study, updatedAt: new Date() }).where(and(scope, eq(learners.kind, "student"))).returning({ id: learners.id })).length);
    return n;
  });
  revalidatePath("/learners");
  return { ok: true, count };
}
