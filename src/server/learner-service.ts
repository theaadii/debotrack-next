import "server-only";
import { and, eq, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { colleges, learners } from "@/db/schema";
import { keysFor } from "@/lib/phone";
import { optional, parseId, str, tidy } from "@/lib/utils";
import { LIMITS, tooLong } from "@/lib/validate";

type Place = { kind: "student" | "professional"; collegeId: number | null; company: string | null };

/** Type, then where they study or work: students pick a college from the list, working professionals type a company. */
export async function readPlace(form: FormData, errors: Record<string, string>): Promise<Place> {
  if (str(form, "kind") === "professional") {
    const company = optional(form, "company");
    const long = tooLong(company, LIMITS.short, "The company");
    if (long) errors.company = long;
    return { kind: "professional", collegeId: null, company };
  }
  return { kind: "student", collegeId: await readCollegeId(form, "college_id", errors), company: null };
}

/** A posted college id that is in the list; empty = null. Anything else adds a field error (no 500 on a bad id). */
export async function readCollegeId(form: FormData, field: string, errors: Record<string, string>): Promise<number | null> {
  const raw = str(form, field);
  if (!raw) return null;
  const id = parseId(raw);
  if (Number.isInteger(id) && (await db.select({ id: colleges.id }).from(colleges).where(eq(colleges.id, id)).limit(1))[0]) return id;
  errors[field] = "That college is no longer in the list. Choose another.";
  return null;
}

/** The listed college with exactly this name (ignoring case and extra spaces), or null. Never creates one. */
export async function findCollegeByName(name: string | null | undefined): Promise<number | null> {
  const clean = name ? tidy(name) : "";
  if (!clean) return null;
  const [hit] = await db.select({ id: colleges.id }).from(colleges).where(sql`lower(${colleges.name}) = lower(${clean})`).limit(1);
  return hit?.id ?? null;
}

/** An existing learner with the same phone (last 10 digits) or email; undefined scope = everyone. */
export async function findExistingLearner(phones: string[], emails: string[], scope?: SQL, exceptId?: number): Promise<number | null> {
  const { phoneKeys, emailKeys } = keysFor(phones, emails);
  if (phoneKeys.length === 0 && emailKeys.length === 0) return null;

  const textArray = (keys: string[]) => sql`ARRAY[${sql.join(keys.map((k) => sql`${k}`), sql`, `)}]::text[]`;
  const parts: SQL[] = [];
  if (phoneKeys.length) parts.push(sql`${learners.phoneKeys} && ${textArray(phoneKeys)}`);
  if (emailKeys.length) parts.push(sql`${learners.emailKeys} && ${textArray(emailKeys)}`);

  const [row] = await db
    .select({ id: learners.id })
    .from(learners)
    .where(and(sql`(${sql.join(parts, sql` or `)})`, scope, exceptId ? ne(learners.id, exceptId) : undefined))
    .orderBy(learners.id)
    .limit(1);
  return row?.id ?? null;
}

/** Fills College / Company / Year / Branch… on an existing learner only where they are still blank. College only for a student, company only for a professional. */
export async function fillBlankDetails(
  learnerId: number,
  details: { collegeId?: number | null; company?: string | null; branch?: string | null; year?: number | null; city?: string | null; qualification?: string | null },
) {
  const [cur] = await db.select().from(learners).where(eq(learners.id, learnerId)).limit(1);
  if (!cur) return;
  const patch: Partial<typeof learners.$inferInsert> = {};
  if (cur.kind === "student" && !cur.collegeId && details.collegeId) patch.collegeId = details.collegeId;
  if (cur.kind === "professional" && !cur.company && details.company) patch.company = details.company;
  if (!cur.branch && details.branch) patch.branch = details.branch;
  if (!cur.year && details.year) patch.year = details.year;
  if (!cur.city && details.city) patch.city = details.city;
  if (!cur.qualification && details.qualification) patch.qualification = details.qualification;
  if (Object.keys(patch).length) await db.update(learners).set({ ...patch, updatedAt: new Date() }).where(eq(learners.id, learnerId));
}
