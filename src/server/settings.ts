import "server-only";
import { cacheLife } from "next/cache";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activityTypes, branches, degrees, designations, followUpTitles, leadSources, roles, settings, users } from "@/db/schema";

/** What the Settings pages (and the app frame) read. */

export function listUsers() {
  return db
    .select({ id: users.id, name: users.name, email: users.email, active: users.active, lastLoginAt: users.lastLoginAt, role: roles.name, roleLevel: roles.level })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    // Role first (rank, then role name), then name case-insensitively, then id so ties never reorder.
    .orderBy(asc(roles.level), asc(roles.name), asc(sql`lower(${users.name})`), asc(users.id));
}

export async function getUser(id: number) {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export const roleNames = () => db.select({ id: roles.id, name: roles.name, level: roles.level }).from(roles).orderBy(asc(roles.level), asc(roles.name));

export function listRoles() {
  return db
    .select({ id: roles.id, name: roles.name, description: roles.description, type: roles.permissionType, scope: roles.viewScope, level: roles.level, count: roles.permissions, members: sql<number>`(select count(*)::int from ${users} where ${users}.role_id = ${roles}.id)` })
    .from(roles)
    .orderBy(asc(roles.level), asc(roles.name));
}

export async function getRole(id: number) {
  const [row] = await db.select().from(roles).where(eq(roles.id, id)).limit(1);
  return row ?? null;
}

/** Degrees, branches and connection designations, each in the order they are offered. */
export function educationEntries() {
  return Promise.all([
    db.select().from(degrees).orderBy(asc(degrees.sortOrder), asc(degrees.id)),
    db.select().from(branches).orderBy(asc(branches.sortOrder), asc(branches.id)),
    db.select().from(designations).orderBy(asc(designations.sortOrder), asc(designations.id)),
  ]);
}

/** Lead sources, activity types and follow-up titles, each in the order they are offered. */
export function pipelineEntries() {
  return Promise.all([
    db.select().from(leadSources).orderBy(asc(leadSources.sortOrder), asc(leadSources.id)),
    db.select().from(activityTypes).orderBy(asc(activityTypes.sortOrder), asc(activityTypes.id)),
    db.select().from(followUpTitles).orderBy(asc(followUpTitles.sortOrder), asc(followUpTitles.id)),
  ]);
}

/**
 * Cached so it can be prerendered into the static shell: nothing request-specific runs before this read, and an
 * uncached DB call during prerender fails the build (the pg pool's Vercel hook calls Date.now()). Refreshes hourly.
 */
export async function footerMessage(fallback: string) {
  "use cache";
  cacheLife("hours");
  const [footer] = await db.select().from(settings).where(eq(settings.key, "footer_message")).limit(1);
  return footer?.value ?? fallback;
}
