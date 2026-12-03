"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { connections, designations } from "@/db/schema";
import { educationLists, readCollegeId } from "@/server/learner-service";
import { fromList } from "@/lib/education";
import { requirePermission } from "@/lib/auth";
import { echo, type FormState } from "@/lib/form-state";
import { optional, str } from "@/lib/utils";
import { isStale, STALE } from "@/server/version";
import { backToList } from "@/server/flash";
import { emailProblem, lengthErrors, LIMITS, phoneProblem } from "@/lib/validate";

export async function saveConnectionAction(id: number | null, _prev: FormState, form: FormData): Promise<FormState> {
  const session = await requirePermission("connections.manage");
  const errors: Record<string, string> = {};
  const name = str(form, "name");
  const phone = optional(form, "phone");
  const email = optional(form, "email");
  if (!name) errors.name = "Enter the name.";
  if (!phone && !email) errors.phone = "Enter a phone number or an email.";
  if (email) { const p = emailProblem(email); if (p) errors.email = p; }
  if (phone) { const p = phoneProblem(phone); if (p) errors.phone = p; }
  Object.assign(errors, lengthErrors({ name: [name, LIMITS.name, "The name"], designation: [optional(form, "designation"), LIMITS.short, "The designation"], notes: [optional(form, "notes"), LIMITS.long, "The notes"] }));
  const collegeId = await readCollegeId(form, "college_id", errors);
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: echo(form) };

  // A role from the list is written the list's way; the branch is kept only for a role that has one (HOD, Faculty…).
  const roles = await db.select({ name: designations.name, hasBranch: designations.hasBranch }).from(designations);
  const designation = fromList(roles.map((r) => r.name), optional(form, "designation"));
  const hasBranch = roles.some((r) => r.hasBranch && r.name === designation);
  const branch = hasBranch ? fromList((await educationLists()).branches, optional(form, "branch")) : null;
  const values = { name, designation, branch, phone, email, collegeId, notes: optional(form, "notes") };
  if (id) {
    const [saved] = await db.select().from(connections).where(eq(connections.id, id)).limit(1);
    if (!saved) return { error: "This connection no longer exists.", values: echo(form) };
    if (isStale(form, "connection", saved)) return { error: STALE, values: echo(form) };
    // The form had no Branch box (the role no longer asks for one): with the role unchanged, the saved branch stays.
    if (!form.has("branch") && designation === saved.designation) values.branch = saved.branch;
    await db.update(connections).set(values).where(eq(connections.id, id));
  } else await db.insert(connections).values({ ...values, ownerId: session.user.id });

  revalidatePath("/connections");
  redirect(`/connections?saved=${id ? "updated" : "created"}`);
}

export async function deleteConnectionAction(id: number) {
  await requirePermission("connections.manage");
  await db.delete(connections).where(eq(connections.id, id));
  revalidatePath("/connections");
  await backToList("/connections", "deleted");
}
