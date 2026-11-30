"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, count, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { randomBytes } from "node:crypto";
import { activityTypes, branches, degrees, leadSources, learners, roles, sessions, users } from "@/db/schema";
import { passwordProblem, requireSession } from "@/lib/auth";
import { createLogin, deleteLogin, updateLogin } from "@/lib/supabase";
import { echo, type FormState } from "@/lib/form-state";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { optionalInt, str, tidy } from "@/lib/utils";
import { emailProblem, LIMITS, tooLong } from "@/lib/validate";
import { announceNotice, clearNotice } from "@/server/notice";
import { emailConfigured, sendEmail } from "@/server/email";
import { redirectWithError } from "@/server/flash";
import { listKey } from "@/lib/education";

async function guard(permission: string) {
  const s = await requireSession();
  if (!s.can(permission)) redirect("/forbidden");
  return s;
}
/** Back to `path` with an error toast (the text goes in a cookie, not the URL). */
const back = (path: string, { error }: { error: string }) => redirectWithError(path, error);

// ------------------------------------------------------------------ users
export async function saveUserAction(id: number | null, _prev: FormState, form: FormData): Promise<FormState> {
  const me = await guard("settings.users");
  const errors: Record<string, string> = {};
  const name = tidy(str(form, "name"));
  const email = str(form, "email").toLowerCase();
  const roleId = optionalInt(form, "role_id");
  const password = str(form, "password");
  const active = form.get("active") === "on";

  if (!name) errors.name = "Enter the name.";
  else if (name.length > LIMITS.name) errors.name = `The name can be at most ${LIMITS.name} characters.`;
  const emailErr = email ? emailProblem(email) : "Enter the email address.";
  if (emailErr) errors.email = emailErr;
  if (!roleId) errors.role_id = "Choose a role.";
  if (!id && !password) errors.password = "Set a password.";
  if (password) {
    const problem = passwordProblem(password);
    if (problem) errors.password = problem;
  }
  if (!errors.email) {
    const [dup] = await db.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${email}`, id ? ne(users.id, id) : undefined)).limit(1);
    if (dup) errors.email = "Another user already has this email.";
  }
  if (id === me.user.id && !active) errors.active = "You can't deactivate your own account.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };

  if (id) {
    // Never leave the system without an active administrator.
    const [role] = await db.select({ type: roles.permissionType }).from(roles).where(eq(roles.id, roleId!)).limit(1);
    if (role?.type !== "all" || !active) {
      const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.permissionType, "all"), eq(users.active, true), ne(users.id, id)));
      if (n === 0) return { error: "This is the only active administrator, so it must stay an active administrator.", values: { ...echo(form), password: "" } };
    }
    const [cur] = await db.select({ email: users.email, authId: users.authId }).from(users).where(eq(users.id, id)).limit(1);
    let authId = cur?.authId ?? null;
    if (!authId) {
      // A user not yet linked to a Supabase login (e.g. created before the move): make one now.
      if (!password) return { fieldErrors: { password: "Set a password for this user." }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
      const made = await createLogin(email, password);
      if (!made.ok) return { fieldErrors: { email: made.error }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
      authId = made.id;
    } else if (password || email !== cur?.email) {
      const err = await updateLogin(authId, { ...(password ? { password } : {}), ...(email !== cur?.email ? { email } : {}) });
      if (err) return { fieldErrors: { [password && !err.includes("email") ? "password" : "email"]: err }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
    }
    await db.update(users).set({ name, email, roleId: roleId!, active, authId }).where(eq(users.id, id));
    // A deactivated user, or one whose password was reset, is signed out everywhere.
    if (!active || password) await db.delete(sessions).where(eq(sessions.userId, id));
  } else {
    const made = await createLogin(email, password);
    if (!made.ok) return { fieldErrors: { email: made.error }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
    try {
      await db.insert(users).values({ name, email, roleId: roleId!, active, authId: made.id });
    } catch (e) {
      await deleteLogin(made.id); // don't leave an orphan login behind
      throw e;
    }
  }
  revalidatePath("/settings/users");
  redirect("/settings/users?saved=saved");
}

/** Removes a user. Their enquiries, learners and quotes stay (they just lose the owner); they are signed out and can never sign in again. */
export async function deleteUserAction(id: number) {
  const me = await guard("settings.users");
  if (id === me.user.id) await back("/settings/users", { error: "You can't delete your own account." });
  const [target] = await db.select({ id: users.id, authId: users.authId, active: users.active, type: roles.permissionType }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, id)).limit(1);
  if (!target) await back("/settings/users", { error: "This user no longer exists." });
  if (target!.type === "all" && target!.active) {
    const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.permissionType, "all"), eq(users.active, true), ne(users.id, id)));
    if (n === 0) await back("/settings/users", { error: "This is the only active administrator, so it can't be deleted." });
  }
  await db.delete(users).where(eq(users.id, id));
  if (target!.authId) await deleteLogin(target!.authId);
  revalidatePath("/settings/users");
  redirect("/settings/users?saved=deleted");
}

/**
 * Emails a user their login details. A saved password can't be read back (Supabase keeps only a hash), so this sets a
 * new temporary password and sends it; the old one stops working and they are signed out everywhere.
 * Nothing changes until email sending is set up, so nobody is locked out by an email that never leaves.
 */
export async function sendLoginDetailsAction(id: number) {
  await guard("settings.users");
  if (!emailConfigured()) await back("/settings/users", { error: "Email sending isn't set up yet, so no login details were sent and the password is unchanged." });
  const [u] = await db.select({ name: users.name, email: users.email, authId: users.authId, active: users.active }).from(users).where(eq(users.id, id)).limit(1);
  if (!u) await back("/settings/users", { error: "This user no longer exists." });
  if (!u!.active) await back("/settings/users", { error: `${u!.name} is disabled. Enable them first.` });
  if (!u!.authId) await back("/settings/users", { error: `${u!.name} has no login yet. Set a password on their edit page.` });

  const password = `Dt-${randomBytes(9).toString("base64url")}9a`;
  const err = await updateLogin(u!.authId!, { password });
  if (err) await back("/settings/users", { error: `Could not set a new password: ${err}` });
  await db.delete(sessions).where(eq(sessions.userId, id));
  const sent = await sendEmail({
    to: u!.email,
    subject: "Your deboTrack login",
    text: `Hi ${u!.name},\n\nHere are your deboTrack login details:\n\nEmail: ${u!.email}\nPassword: ${password}\n\nThis replaces your previous password. Keep it private.\n`,
  });
  // The password is already changed. It is never put in a URL or a log, so on a failed send the administrator sets one by hand.
  if (!sent.ok) await back("/settings/users", { error: `The password was changed but the email failed (${sent.error}). Set a new password for ${u!.name} on their edit page and tell them.` });
  redirect("/settings/users?saved=sent");
}

// ------------------------------------------------------------------ roles
export async function saveRoleAction(id: number | null, _prev: FormState, form: FormData): Promise<FormState> {
  await guard("settings.roles");
  const name = tidy(str(form, "name"));
  if (!name) return { fieldErrors: { name: "Enter the role name." }, values: echo(form) };
  const lenErr = tooLong(name, LIMITS.name, "The role name") ?? tooLong(str(form, "description"), LIMITS.long, "The description");
  if (lenErr) return { fieldErrors: { [tooLong(name, LIMITS.name, "x") ? "name" : "description"]: lenErr }, values: echo(form) };
  const [dup] = await db.select({ id: roles.id }).from(roles).where(and(sql`lower(${roles.name}) = lower(${name})`, id ? ne(roles.id, id) : undefined)).limit(1);
  if (dup) return { fieldErrors: { name: "A role with this name already exists." }, values: echo(form) };

  const permissionType = str(form, "permission_type") === "all" ? "all" : "custom";
  const permissions = form.getAll("permissions").filter((p): p is string => typeof p === "string" && ALL_PERMISSIONS.includes(p));
  const viewScope = str(form, "view_scope") === "own" ? "own" : "all";
  if (permissionType === "custom" && permissions.length === 0) return { error: "Tick at least one permission, or choose Full access. A role with nothing ticked can't open anything.", values: echo(form) };
  const values = { name, description: str(form, "description") || null, permissionType, permissions: permissionType === "all" ? [] : permissions, viewScope } as const;

  if (id) {
    if (permissionType !== "all") {
      const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.permissionType, "all"), eq(users.active, true), ne(roles.id, id)));
      const [current] = await db.select({ type: roles.permissionType }).from(roles).where(eq(roles.id, id)).limit(1);
      if (current?.type === "all" && n === 0) return { error: "This role is the only way to have an administrator, so it must keep full access.", values: echo(form) };
    }
    await db.update(roles).set(values).where(eq(roles.id, id));
  } else {
    await db.insert(roles).values(values);
  }
  revalidatePath("/settings/roles");
  redirect("/settings/roles?saved=saved");
}

export async function deleteRoleAction(id: number) {
  await guard("settings.roles");
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).where(eq(users.roleId, id));
  if (n > 0) await back("/settings/roles", { error: `${n} user(s) still have this role. Move them to another role first.` });
  await db.delete(roles).where(eq(roles.id, id));
  revalidatePath("/settings/roles");
  redirect("/settings/roles?saved=deleted");
}

// ------------------------------------------------------------------ lead sources and activity types
// Pipeline statuses are a fixed Postgres enum: they are changed only by a database migration.
const PIPE = "/settings/pipeline";

/** A checked, unique name for a source or an activity type (redirects back with the problem otherwise). */
async function uniqueName(table: typeof leadSources | typeof activityTypes, id: number | null, form: FormData) {
  await guard("settings.pipeline");
  const name = tidy(str(form, "name"));
  if (!name) await back(PIPE, { error: "Enter a name." });
  if (name.length > 60) await back(PIPE, { error: "Keep the name to 60 characters." });
  const [dup] = await db.select({ id: table.id }).from(table).where(and(sql`lower(${table.name}) = lower(${name})`, id ? ne(table.id, id) : undefined)).limit(1);
  if (dup) await back(PIPE, { error: `"${name}" already exists.` });
  return name;
}
const saved = () => {
  revalidatePath(PIPE);
  redirect(`${PIPE}?saved=saved`);
};

export async function saveSourceAction(id: number | null, form: FormData) {
  const name = await uniqueName(leadSources, id, form);
  if (id) await db.update(leadSources).set({ name }).where(eq(leadSources.id, id));
  else await db.insert(leadSources).values({ name });
  saved();
}

/** An activity kind (Note, Call…): "has a date" makes the Plan form ask when it is planned. */
export async function saveActivityTypeAction(id: number | null, form: FormData) {
  const name = await uniqueName(activityTypes, id, form);
  const hasDate = form.get("has_date") === "on";
  if (id) await db.update(activityTypes).set({ name, hasDate }).where(eq(activityTypes.id, id));
  else await db.insert(activityTypes).values({ name, hasDate });
  saved();
}

export async function deleteSourceAction(id: number) {
  await guard("settings.pipeline");
  await db.delete(leadSources).where(eq(leadSources.id, id));
  revalidatePath(PIPE);
  redirect(`${PIPE}?saved=deleted`);
}
// ------------------------------------------------------------------ degrees and branches
const EDU = "/settings/education";
const LISTS = {
  degree: { table: degrees, column: learners.qualification, field: "qualification" },
  branch: { table: branches, column: learners.branch, field: "branch" },
} as const;
const listOf = (kind: unknown) => (kind === "degree" || kind === "branch" ? LISTS[kind] : null);

/** Adds or renames a degree / branch. A rename also renames it on every learner that has it, so nobody is left on the old name. */
export async function saveListItemAction(kind: "degree" | "branch", id: number | null, form: FormData) {
  await guard("settings.pipeline");
  const l = listOf(kind);
  if (!l) await back(EDU, { error: "Unknown list." });
  const name = tidy(str(form, "name"));
  if (!name) await back(EDU, { error: "Enter a name." });
  if (name.length > LIMITS.short) await back(EDU, { error: `Keep the name to ${LIMITS.short} characters.` });
  // Same matching as imports use ("B.E." = "BE"), so the list never holds two spellings of one entry.
  const others = await db.select({ id: l!.table.id, name: l!.table.name }).from(l!.table);
  const dup = others.find((o) => o.id !== id && listKey(o.name) === listKey(name));
  if (dup) await back(EDU, { error: `"${name}" is already in the list as "${dup.name}".` });
  if (id) {
    const [old] = await db.select({ name: l!.table.name }).from(l!.table).where(eq(l!.table.id, id)).limit(1);
    if (!old) await back(EDU, { error: "That entry no longer exists." });
    await db.transaction(async (tx) => {
      await tx.update(l!.table).set({ name }).where(eq(l!.table.id, id));
      if (old!.name !== name) await tx.update(learners).set({ [l!.field]: name }).where(eq(l!.column, old!.name));
    });
  } else {
    await db.insert(l!.table).values({ name });
  }
  revalidatePath(EDU);
  redirect(`${EDU}?saved=saved`);
}

/** Removes it from the list. Learners who have it keep it (it still shows on their dropdown). */
export async function deleteListItemAction(kind: "degree" | "branch", id: number) {
  await guard("settings.pipeline");
  const l = listOf(kind);
  if (!l) await back(EDU, { error: "Unknown list." });
  await db.delete(l!.table).where(eq(l!.table.id, id));
  revalidatePath(EDU);
  redirect(`${EDU}?saved=deleted`);
}

/** Activities already logged keep their title and date; they just lose the kind's name. */
export async function deleteActivityTypeAction(id: number) {
  await guard("settings.pipeline");
  await db.delete(activityTypes).where(eq(activityTypes.id, id));
  revalidatePath(PIPE);
  redirect(`${PIPE}?saved=deleted`);
}

// ------------------------------------------------------------------ shutdown notice
export async function announceNoticeAction(form: FormData) {
  await guard("notice.manage");
  const minutes = Math.min(240, Math.max(1, optionalInt(form, "minutes") ?? 10));
  await announceNotice(minutes, str(form, "message"));
  revalidatePath("/settings/notice");
  redirect("/settings/notice?saved=saved");
}

export async function clearNoticeAction() {
  await guard("notice.manage");
  await clearNotice();
  revalidatePath("/settings/notice");
  redirect("/settings/notice?saved=saved");
}
