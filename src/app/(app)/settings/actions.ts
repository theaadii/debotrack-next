"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, count, eq, inArray, lt, ne, notInArray, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { randomBytes } from "node:crypto";
import { activityTypes, branches, connections, degrees, designations, leadSources, learners, roles, sessions, users } from "@/db/schema";
import { passwordProblem, requirePermission, requireSession, type Session } from "@/lib/auth";
import { createLogin, deleteLogin, updateLogin } from "@/lib/supabase";
import { echo, type FormState } from "@/lib/form-state";
import { ALL_PERMISSIONS, MAX_LEVEL, rankProblem, SUPER_LEVEL } from "@/lib/permissions";
import { optionalInt, str, tidy } from "@/lib/utils";
import { emailProblem, LIMITS, tooLong } from "@/lib/validate";
import { announceNotice, clearNotice } from "@/server/notice";
import { emailConfigured } from "@/server/email";
import { sendCredentials } from "@/server/credentials-email";
import { redirectWithError } from "@/server/flash";
import { isStale, STALE } from "@/server/version";
import { listKey } from "@/lib/education";
import { bulkIds, SEND_BATCH, type BulkResult, type SendResult } from "@/lib/list-params";

/** Back to `path` with an error toast (the text goes in a cookie, not the URL). */
const back = (path: string, { error }: { error: string }) => redirectWithError(path, error);

// ------------------------------------------------------------------ users
/** Whether any of these users ranks above `me` (a smaller level number): only they, or someone above, may change them. */
async function ranksAbove(me: Session, ids: number[]) {
  const [r] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(inArray(users.id, ids), lt(roles.level, me.user.level)));
  return (r?.n ?? 0) > 0;
}

/** Why `me` can't save user `id` (null: a new one) with a role of `level`, or null when it's fine. The Super Admin is one person, and stays. */
async function hierarchyProblem(me: Session, id: number | null, level: number): Promise<string | null> {
  const now = id ? (await db.select({ level: roles.level }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, id)).limit(1))[0]?.level : undefined;
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.level, SUPER_LEVEL), id ? ne(users.id, id) : undefined));
  return rankProblem(me.user.level, now, level, n);
}

export async function saveUserAction(id: number | null, _prev: FormState, form: FormData): Promise<FormState> {
  const me = await requirePermission("settings.users");
  const errors: Record<string, string> = {};
  const name = tidy(str(form, "name"));
  const email = str(form, "email").toLowerCase();
  const roleId = optionalInt(form, "role_id");
  const password = str(form, "password");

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
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };

  const [chosen] = await db.select({ level: roles.level, type: roles.permissionType }).from(roles).where(eq(roles.id, roleId!)).limit(1);
  if (!chosen) return { fieldErrors: { role_id: "Choose a role." }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
  const ranked = await hierarchyProblem(me, id, chosen.level);
  if (ranked) return { error: ranked, values: { ...echo(form), password: "" } };

  let mailed: "created" | "reset" | null = null;
  if (id) {
    const [cur] = await db.select({ name: users.name, email: users.email, roleId: users.roleId, authId: users.authId, active: users.active }).from(users).where(eq(users.id, id)).limit(1);
    if (!cur) return { error: "This user no longer exists." };
    if (isStale(form, "user", cur)) return { error: STALE, values: { ...echo(form), password: "" } };
    const active = cur.active;
    // Never leave the system without an active administrator.
    if (active && chosen.type !== "all") {
      if ((await otherActiveAdmins([id])) === 0) return { error: "This is the only active administrator, so it must stay an active administrator.", values: { ...echo(form), password: "" } };
    }
    let authId = cur.authId ?? null;
    if (!authId) {
      // A user not yet linked to a Supabase login (e.g. created before the move): make one now.
      if (!password) return { fieldErrors: { password: "Set a password for this user." }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
      const made = await createLogin(email, password);
      if (!made.ok) return { fieldErrors: { email: made.error }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
      authId = made.id;
    } else if (password || email !== cur.email) {
      const err = await updateLogin(authId, { ...(password ? { password } : {}), ...(email !== cur.email ? { email } : {}) });
      if (err) return { fieldErrors: { [password && !err.includes("email") ? "password" : "email"]: err }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
    }
    try {
      await db.transaction(async (tx) => {
        await tx.update(users).set({ name, email, roleId: roleId!, authId }).where(eq(users.id, id));
        // A user whose password was reset is signed out everywhere.
        if (password) await tx.delete(sessions).where(eq(sessions.userId, id));
      });
    } catch (e) {
      // Nothing was saved here, so the login must not keep a new email (or exist at all) on its own.
      if (!cur.authId) await deleteLogin(authId);
      else if (email !== cur.email) await updateLogin(authId, { email: cur.email });
      throw e;
    }
    // A password someone else set is told to its owner; one you set for yourself needs no email.
    if (password && id !== me.user.id) mailed = "reset";
  } else {
    const made = await createLogin(email, password);
    if (!made.ok) return { fieldErrors: { email: made.error }, error: "Please fix the highlighted fields.", values: { ...echo(form), password: "" } };
    try {
      await db.insert(users).values({ name, email, roleId: roleId!, active: true, authId: made.id });
    } catch (e) {
      await deleteLogin(made.id); // don't leave an orphan login behind
      throw e;
    }
    mailed = "created";
  }
  revalidatePath("/settings/users");
  if (mailed && emailConfigured()) {
    // The user is saved either way; if the email fails the administrator has to pass the password on by hand.
    const sent = await sendCredentials({ name, email, password }, mailed);
    if (!sent.ok) return redirectWithError("/settings/users", `Saved, but the login email wasn't sent (${sent.error}) Tell them their password yourself.`);
    redirect("/settings/users?saved=sent");
  }
  redirect("/settings/users?saved=saved");
}

/** Active administrators other than `exceptIds`: there must always be at least one. */
async function otherActiveAdmins(exceptIds: number[]) {
  const [{ n } = { n: 0 }] = await db
    .select({ n: count() })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(roles.permissionType, "all"), eq(users.active, true), exceptIds.length ? notInArray(users.id, exceptIds) : undefined));
  return n;
}

/** Turns a user's sign-in on or off (the switch in the Users table). Turning it off signs them out everywhere. */
export async function setUserActiveAction(id: number, active: boolean): Promise<BulkResult> {
  const me = await requireSession();
  if (!me.can("settings.users")) return { ok: false, error: "You don't have permission to change users." };
  const [u] = await db.select({ id: users.id, name: users.name, type: roles.permissionType }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, id)).limit(1);
  if (!u) return { ok: false, error: "This user no longer exists." };
  if (await ranksAbove(me, [id])) return { ok: false, error: "This person ranks above you, so you can't change them." };
  if (!active && id === me.user.id) return { ok: false, error: "You can't turn off your own sign-in." };
  if (!active && u.type === "all" && (await otherActiveAdmins([id])) === 0) return { ok: false, error: "This is the only active administrator, so their sign-in must stay on." };
  await db.transaction(async (tx) => {
    await tx.update(users).set({ active: !!active }).where(eq(users.id, id));
    if (!active) await tx.delete(sessions).where(eq(sessions.userId, id));
  });
  revalidatePath("/settings/users");
  return { ok: true, count: 1 };
}

/**
 * Removes users. Their leads, learners and quotes stay (they just lose the owner); they are signed out and can never sign
 * in again. Refuses your own account, and anything that would leave no active administrator.
 */
export async function bulkDeleteUsersAction(rawIds: unknown): Promise<BulkResult> {
  const me = await requireSession();
  if (!me.can("settings.users")) return { ok: false, error: "You don't have permission to delete users." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  if (ids.includes(me.user.id)) return { ok: false, error: "You can't delete your own account. Untick yourself." };
  if (await ranksAbove(me, ids)) return { ok: false, error: "Someone selected ranks above you, so you can't delete them." };
  if ((await otherActiveAdmins(ids)) === 0) return { ok: false, error: "That would leave no active administrator. Keep at least one." };
  const gone = await db.delete(users).where(inArray(users.id, ids)).returning({ authId: users.authId });
  for (const g of gone) if (g.authId) await deleteLogin(g.authId);
  revalidatePath("/settings/users");
  return { ok: true, count: gone.length };
}

/**
 * Sets a new temporary password and emails it (a saved password can't be read back: Supabase keeps only a hash). The old
 * one stops working and they are signed out. Returns why it didn't send, or null.
 */
async function sendLoginDetails(id: number): Promise<string | null> {
  const [u] = await db.select({ name: users.name, email: users.email, authId: users.authId, active: users.active }).from(users).where(eq(users.id, id)).limit(1);
  if (!u) return "This user no longer exists.";
  if (!u.active) return `${u.name}'s sign-in is off.`;
  if (!u.authId) return `${u.name} has no login yet; set a password on their edit page.`;
  const password = `Dt-${randomBytes(9).toString("base64url")}9a`;
  const err = await updateLogin(u.authId, { password });
  if (err) return `${u.name}: could not set a new password (${err}).`;
  await db.delete(sessions).where(eq(sessions.userId, id));
  const sent = await sendCredentials({ name: u.name, email: u.email, password }, "reset");
  // The password is already changed; it is never put in a URL or a log, so the administrator sets one by hand.
  return sent.ok ? null : `${u.name}: the password was changed but the email failed (${sent.error}); set a new password on their edit page.`;
}

/**
 * Emails login details to the selected users, at most SEND_BATCH per call (the first ones; the rest are counted in
 * `remaining` for the caller to send again). Nothing happens until email sending is set up.
 */
export async function bulkSendLoginDetailsAction(rawIds: unknown): Promise<SendResult> {
  const me = await requireSession();
  if (!me.can("settings.users")) return { ok: false, error: "You don't have permission to change users." };
  if (!emailConfigured()) return { ok: false, error: "Email sending isn't set up yet, so nothing was sent and no password changed." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  if (ids.includes(me.user.id)) return { ok: false, error: "That would replace your own password. Untick yourself." };
  if (await ranksAbove(me, ids)) return { ok: false, error: "Someone selected ranks above you, so you can't change their password." };
  const batch = ids.slice(0, SEND_BATCH);
  const remaining = ids.length - batch.length;
  const done: number[] = [];
  const failed: { id: number; reason: string }[] = [];
  for (const id of batch) {
    const reason = await sendLoginDetails(id);
    if (reason) failed.push({ id, reason });
    else done.push(id);
  }
  revalidatePath("/settings/users");
  const error = failed.slice(0, 3).map((f) => f.reason).join(" ") || undefined;
  if (done.length === 0) return { ok: false, error: error ?? "Nothing was sent.", done, failed, remaining };
  return { ok: true, count: done.length, ...(error ? { error } : {}), done, failed, remaining };
}

// ------------------------------------------------------------------ roles
export async function saveRoleAction(id: number | null, _prev: FormState, form: FormData): Promise<FormState> {
  await requirePermission("settings.roles");
  const name = tidy(str(form, "name"));
  if (!name) return { fieldErrors: { name: "Enter the role name." }, values: echo(form) };
  const lenErr = tooLong(name, LIMITS.name, "The role name") ?? tooLong(str(form, "description"), LIMITS.long, "The description");
  if (lenErr) return { fieldErrors: { [tooLong(name, LIMITS.name, "x") ? "name" : "description"]: lenErr }, values: echo(form) };
  const [dup] = await db.select({ id: roles.id }).from(roles).where(and(sql`lower(${roles.name}) = lower(${name})`, id ? ne(roles.id, id) : undefined)).limit(1);
  if (dup) return { fieldErrors: { name: "A role with this name already exists." }, values: echo(form) };

  const [saved] = id ? await db.select().from(roles).where(eq(roles.id, id)).limit(1) : [];
  if (id && !saved) return { error: "This role no longer exists.", values: echo(form) };
  if (saved && isStale(form, "role", saved)) return { error: STALE, values: echo(form) };
  // The Super Admin role is fixed: level 1 and full access. Every other role takes level 2 or more.
  const isSuper = saved?.level === SUPER_LEVEL;
  const level = isSuper ? SUPER_LEVEL : (optionalInt(form, "level") ?? 0);
  if (!isSuper && !(level > SUPER_LEVEL && level <= MAX_LEVEL)) return { fieldErrors: { level: `Enter a level from ${SUPER_LEVEL + 1} to ${MAX_LEVEL} (${SUPER_LEVEL} is the Super Admin).` }, error: "Please fix the highlighted fields.", values: echo(form) };

  const permissionType = isSuper || str(form, "permission_type") === "all" ? "all" : "custom";
  const permissions = form.getAll("permissions").filter((p): p is string => typeof p === "string" && ALL_PERMISSIONS.includes(p));
  const viewScope = isSuper || str(form, "view_scope") !== "own" ? "all" : "own";
  if (permissionType === "custom" && permissions.length === 0) return { error: "Tick at least one permission, or choose Full access. A role with nothing ticked can't open anything.", values: echo(form) };
  const values = { name, description: str(form, "description") || null, permissionType, permissions: permissionType === "all" ? [] : permissions, viewScope, level } as const;

  if (id) {
    if (permissionType !== "all") {
      const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(and(eq(roles.permissionType, "all"), eq(users.active, true), ne(roles.id, id)));
      if (saved.permissionType === "all" && n === 0) return { error: "This role is the only way to have an administrator, so it must keep full access.", values: echo(form) };
    }
    await db.update(roles).set(values).where(eq(roles.id, id));
  } else {
    await db.insert(roles).values(values);
  }
  revalidatePath("/settings/roles");
  redirect("/settings/roles?saved=saved");
}

export async function deleteRoleAction(id: number) {
  await requirePermission("settings.roles");
  const [role] = await db.select({ level: roles.level }).from(roles).where(eq(roles.id, id)).limit(1);
  if (role?.level === SUPER_LEVEL) await back("/settings/roles", { error: "The Super Admin role can't be deleted." });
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
  await requirePermission("settings.pipeline");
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
  await requirePermission("settings.pipeline");
  await db.delete(leadSources).where(eq(leadSources.id, id));
  revalidatePath(PIPE);
  redirect(`${PIPE}?saved=deleted`);
}
// ------------------------------------------------------------------ degrees, branches and designations
const EDU = "/settings/education";
/** Each list, and what a rename must update so nobody is left on the old name (records keep the text, not an id). */
const LISTS = {
  degree: { table: degrees, rename: (tx: Tx, from: string, to: string) => tx.update(learners).set({ qualification: to }).where(eq(learners.qualification, from)) },
  branch: {
    table: branches,
    rename: async (tx: Tx, from: string, to: string) => {
      await tx.update(learners).set({ branch: to }).where(eq(learners.branch, from));
      await tx.update(connections).set({ branch: to }).where(eq(connections.branch, from));
    },
  },
  designation: { table: designations, rename: (tx: Tx, from: string, to: string) => tx.update(connections).set({ designation: to }).where(eq(connections.designation, from)) },
} as const;
type ListKind = keyof typeof LISTS;
// `kind` arrives from the browser (a bound argument), so it is checked, never trusted.
const listOf = (kind: unknown) => (kind === "degree" || kind === "branch" || kind === "designation" ? LISTS[kind] : null);

/** Adds (`id` null) or renames one entry; a designation also saves "has a branch". Returns the problem, if any. */
async function saveListItem(kind: ListKind, id: number | null, rawName: string, hasBranch: boolean): Promise<string | null> {
  const l = LISTS[kind];
  const name = tidy(rawName);
  if (!name) return "Enter a name.";
  if (name.length > LIMITS.short) return `Keep the name to ${LIMITS.short} characters.`;
  // Same matching as imports use ("B.E." = "BE"), so the list never holds two spellings of one entry.
  const others = await db.select({ id: l.table.id, name: l.table.name, sortOrder: l.table.sortOrder }).from(l.table);
  const dup = others.find((o) => o.id !== id && listKey(o.name) === listKey(name));
  if (dup) return `"${name}" is already in the list as "${dup.name}".`;
  const flags = kind === "designation" ? { hasBranch } : {};
  if (id) {
    const old = others.find((o) => o.id === id);
    if (!old) return "That entry no longer exists.";
    await db.transaction(async (tx) => {
      await tx.update(l.table).set({ name, ...flags }).where(eq(l.table.id, id));
      if (old.name !== name) await l.rename(tx, old.name, name);
    });
  } else {
    // New entries go to the end of the list.
    await db.insert(l.table).values({ name, sortOrder: Math.max(0, ...others.map((o) => o.sortOrder)) + 1, ...flags });
  }
  return null;
}

/**
 * The page's one Save: every pending add / rename across the three lists. Each is saved on its own, so one refused
 * entry (a duplicate, say) doesn't drop the rest; `errors` says which, keyed "kind:id" ("kind:new" for an added one).
 */
export async function saveListsAction(edits: { kind: string; id: number | null; name: string; hasBranch?: boolean }[]): Promise<{ ok: boolean; error?: string; errors: Record<string, string> }> {
  await requirePermission("settings.pipeline");
  const errors: Record<string, string> = {};
  if (!Array.isArray(edits) || edits.length > 500) return { ok: false, error: "Nothing to save.", errors };
  for (const e of edits) {
    const kind = typeof e?.kind === "string" && listOf(e.kind) ? (e.kind as ListKind) : null;
    const key = `${e?.kind}:${e?.id ?? "new"}`;
    if (!kind || typeof e.name !== "string" || !(e.id === null || (Number.isInteger(e.id) && e.id > 0))) errors[key] = "Unknown list.";
    else {
      try {
        const problem = await saveListItem(kind, e.id, e.name, e.hasBranch === true);
        if (problem) errors[key] = problem;
      } catch (err) {
        console.error("saveListsAction", key, err);
        errors[key] = "Could not save this one.";
      }
    }
  }
  revalidatePath(EDU);
  const failed = Object.keys(errors).length;
  return { ok: failed === 0, error: failed ? `${failed} ${failed === 1 ? "change was" : "changes were"} not saved. See the fields marked in red.` : undefined, errors };
}

/** Removes it from the list. Records that have it keep it (it still shows on their dropdown). */
export async function deleteListItemAction(kind: ListKind, id: number): Promise<{ ok: boolean; error?: string }> {
  await requirePermission("settings.pipeline");
  const l = listOf(kind);
  if (!l) return { ok: false, error: "Unknown list." };
  await db.delete(l.table).where(eq(l.table.id, id));
  revalidatePath(EDU); // no redirect: it would remount the page and wipe the other unsaved edits
  return { ok: true };
}

/** Saves a new order (from dragging in Settings): `ids` in the order they should be offered. */
export async function reorderListAction(kind: ListKind, rawIds: unknown): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("settings.pipeline")) return { ok: false, error: "You don't have permission to change these lists." };
  const l = listOf(kind);
  if (!l) return { ok: false, error: "Unknown list." };
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing to sort." };
  await db.transaction(async (tx) => {
    for (const [i, rowId] of ids.entries()) await tx.update(l.table).set({ sortOrder: i + 1 }).where(eq(l.table.id, rowId));
  });
  revalidatePath(EDU);
  return { ok: true };
}

/** Activities already logged keep their title and date; they just lose the kind's name. */
export async function deleteActivityTypeAction(id: number) {
  await requirePermission("settings.pipeline");
  await db.delete(activityTypes).where(eq(activityTypes.id, id));
  revalidatePath(PIPE);
  redirect(`${PIPE}?saved=deleted`);
}

// ------------------------------------------------------------------ shutdown notice
export async function announceNoticeAction(form: FormData) {
  await requirePermission("notice.manage");
  const minutes = Math.min(240, Math.max(1, optionalInt(form, "minutes") ?? 10));
  await announceNotice(minutes, str(form, "message"));
  revalidatePath("/settings/notice");
  redirect("/settings/notice?saved=saved");
}

export async function clearNoticeAction() {
  await requirePermission("notice.manage");
  await clearNotice();
  revalidatePath("/settings/notice");
  redirect("/settings/notice?saved=saved");
}
