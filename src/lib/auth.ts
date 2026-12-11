import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { and, count, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts, roles, sessions, users } from "@/db/schema";
import { hasPermission } from "./permissions";
import { supabaseAnon } from "./supabase";

const COOKIE = "dt_session";
/** Signed out after this long without a click or key press (see touchSession). */
const IDLE_HOURS = 3;
/** The longest a session can be kept going, however active: the browser drops the cookie and the server stops extending it. */
const MAX_DAYS = 30;
const MAX_FAILURES = 5;
const WINDOW_MINUTES = 15;

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  roleName: string;
  permissionType: "all" | "custom";
  permissions: string[];
  viewScope: "all" | "own";
  level: number;
  /** Signed in with a password someone else set: only the change-password page is open until they choose their own. */
  mustChangePassword: boolean;
};

export type Session = { user: SessionUser; can: (key: string) => boolean };

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/** The signed-in user for this request, or null: including one who still has to choose a password (see `getSession`). Cached per request. */
export const getPendingSession = cache(async (): Promise<Session | null> => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;

  const [row] = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      id: users.id,
      name: users.name,
      email: users.email,
      active: users.active,
      mustChangePassword: users.mustChangePassword,
      roleName: roles.name,
      permissionType: roles.permissionType,
      permissions: roles.permissions,
      viewScope: roles.viewScope,
      level: roles.level,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .innerJoin(roles, eq(roles.id, users.roleId))
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, sql`now()`)))
    .limit(1);

  if (!row || !row.active) return null;

  const user: SessionUser = {
    id: row.id,
    name: row.name,
    email: row.email,
    roleName: row.roleName,
    permissionType: row.permissionType,
    permissions: row.permissions,
    viewScope: row.viewScope,
    level: row.level,
    mustChangePassword: row.mustChangePassword,
  };
  return { user, can: (key) => hasPermission(user, key) };
});

/** The signed-in user, or null. Someone who still has to choose their own password counts as signed out here (the exports and APIs stay shut). */
export const getSession = cache(async (): Promise<Session | null> => {
  const s = await getPendingSession();
  return s && !s.user.mustChangePassword ? s : null;
});

/** Pages and actions: the login page when signed out, the change-password page until a first password has been chosen. */
export async function requireSession(): Promise<Session> {
  const s = await getPendingSession();
  if (!s) redirect("/login");
  if (s.user.mustChangePassword) redirect("/change-password");
  return s;
}

/** Pages: also require a permission, otherwise show the "not allowed" page. */
export async function requirePermission(key: string): Promise<Session> {
  const s = await requireSession();
  if (!s.can(key)) redirect("/forbidden");
  return s;
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + IDLE_HOURS * 3600_000);
  const h = await headers();

  await db.insert(sessions).values({
    id: sha256(token),
    userId,
    expiresAt,
    ip: await clientIp(),
    userAgent: h.get("user-agent")?.slice(0, 250) ?? null,
  });
  await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  // Housekeeping: forget sessions that ended more than a day ago.
  await db.delete(sessions).where(lt(sessions.expiresAt, sql`now() - interval '1 day'`));

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.COOKIE_SECURE !== "false",
    path: "/",
    maxAge: MAX_DAYS * 86400,
  });
}

/**
 * The person is using the app: push the expiry another IDLE_HOURS ahead. False when the session has already ended.
 * Only real activity calls this (components/shell/session-keep-alive.tsx), never a background poll.
 */
export async function touchSession(): Promise<boolean> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return false;
  const rows = await db
    .update(sessions)
    .set({ expiresAt: sql`now() + make_interval(hours => ${IDLE_HOURS})` })
    .where(and(eq(sessions.id, sha256(token)), gt(sessions.expiresAt, sql`now()`), gt(sessions.createdAt, sql`now() - make_interval(days => ${MAX_DAYS})`)))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await db.delete(sessions).where(eq(sessions.id, sha256(token)));
  jar.delete(COOKIE);
}

/** Password rules for new passwords. Returns an error message, or null when fine. */
export function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters.";
  // Supabase Auth (bcrypt) only reads the first 72 bytes, so a longer password would be silently cut short.
  if (new TextEncoder().encode(pw).length > 72) return "Use at most 72 characters.";
  if (!/[a-z]/.test(pw) || !/[A-Z]/.test(pw) || !/\d/.test(pw)) return "Use upper-case, lower-case letters and a number.";
  return null;
}

type LoginResult = { ok: true } | { ok: false; error: string };

/** Checks the credentials, with a lock-out after repeated failures (per email+IP, and per IP). */
export async function attemptLogin(email: string, password: string): Promise<LoginResult> {
  // On Vercel x-forwarded-for is set by the platform, so a caller can't choose their own address.
  const ip = await clientIp();
  const keys = [`${email.toLowerCase()}|${ip}`, `ip|${ip}`];

  // Write the attempt down before counting: guesses sent all at once then see each other, instead of all reading the
  // same old count and all getting through.
  const mine = (await db.insert(loginAttempts).values(keys.map((key) => ({ key }))).returning({ id: loginAttempts.id })).map((r) => r.id);
  const since = sql`now() - make_interval(mins => ${WINDOW_MINUTES})`;
  const recent = async (key: string) =>
    (await db.select({ n: count() }).from(loginAttempts).where(and(eq(loginAttempts.key, key), gt(loginAttempts.createdAt, since))))[0]?.n ?? 0;

  if ((await recent(keys[0]!)) > MAX_FAILURES || (await recent(keys[1]!)) > MAX_FAILURES * 4) {
    // A refused attempt doesn't make the wait longer.
    await db.delete(loginAttempts).where(inArray(loginAttempts.id, mine));
    return { ok: false, error: `Too many attempts. Try again in ${WINDOW_MINUTES} minutes.` };
  }

  // Always ask Supabase, even for an unknown email, so both failures take about the same time.
  const { data, error } = await supabaseAnon().auth.signInWithPassword({ email, password });
  const [user] = await db
    .select({ id: users.id, authId: users.authId, active: users.active })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.toLowerCase()}`)
    .limit(1);

  // The Supabase project may hold other people's logins: only a login linked to an active user here gets in.
  if (error || !data.user || !user || !user.active || user.authId !== data.user.id) return { ok: false, error: "Wrong email or password." };

  // Signed in: forget this person's failures, and don't count this attempt against the address.
  await db.delete(loginAttempts).where(or(eq(loginAttempts.key, keys[0]!), inArray(loginAttempts.id, mine)));
  await createSession(user.id);
  return { ok: true };
}

export async function verifyPassword(userId: number, password: string): Promise<boolean> {
  const [u] = await db.select({ email: users.email, authId: users.authId }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u?.authId) return false;
  const { data, error } = await supabaseAnon().auth.signInWithPassword({ email: u.email, password });
  return !error && data.user?.id === u.authId;
}
