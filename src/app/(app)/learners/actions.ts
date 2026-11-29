"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { colleges, learners } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { keysFor, splitList } from "@/lib/phone";
import { optional, optionalInt, tidy, str } from "@/lib/utils";
import { collegeErrors, learnerErrors } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { findCollegeByName, findExistingLearner, readPlace } from "@/server/learner-service";
import { learnerScope } from "@/server/scope";

function read(form: FormData) {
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
  const [row] = await db
    .insert(learners)
    .values({ name: l.name, phones: l.phones, emails: l.emails, ...keysFor(l.phones, l.emails), ...place, branch: l.branch, year: l.year, city: l.city, qualification: l.qualification, ownerId })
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
  await db
    .update(learners)
    .set({ name: l.name, phones: l.phones, emails: l.emails, ...keysFor(l.phones, l.emails), ...place, branch: l.branch, year: l.year, city: l.city, qualification: l.qualification, ...(ownerId !== undefined ? { ownerId } : {}), updatedAt: new Date() })
    .where(eq(learners.id, id));
  revalidatePath("/learners");
  revalidatePath(`/learners/${id}`);
  redirect(`/learners/${id}?saved=updated`);
}

export async function deleteLearnerAction(id: number) {
  const session = await requireSession();
  if (!session.can("learners.manage")) redirect("/forbidden");
  await db.delete(learners).where(and(eq(learners.id, id), learnerScope(session)));
  revalidatePath("/learners");
  revalidatePath("/leads");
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
