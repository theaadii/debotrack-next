import "server-only";
import { and, asc, eq, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { branches, colleges, degrees, learners, users } from "@/db/schema";
import { emailKey, keysFor, phoneKey } from "@/lib/phone";
import { EXPERIENCE_RANGES, optional, parseId, str, tidy } from "@/lib/utils";
import { lengthErrors, LIMITS } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { fromList } from "@/lib/education";

/** The fields that depend on the learner's type. The other type's fields are always null (a database check enforces it). */
export type Place = {
  kind: "student" | "professional";
  collegeId: number | null; branch: string | null; year: number | null; qualification: string | null;
  company: string | null; workDesignation: string | null; experienceYears: number | null;
};

const NO_STUDY = { collegeId: null, branch: null, year: null, qualification: null } as const;
const NO_WORK = { company: null, workDesignation: null, experienceYears: null } as const;

/** A full Place for `kind`: the other type's fields are always null (the learners_place_by_kind CHECK). */
export function placeFor(kind: "student", f: Partial<Pick<Place, "collegeId" | "branch" | "year" | "qualification">>): Place;
export function placeFor(kind: "professional", f: Partial<Pick<Place, "company" | "workDesignation" | "experienceYears">>): Place;
export function placeFor(kind: Place["kind"], f: Record<string, never>): Place;
export function placeFor(kind: Place["kind"], f: Partial<Place>): Place {
  return kind === "professional"
    ? { kind, ...NO_STUDY, company: f.company ?? null, workDesignation: f.workDesignation ?? null, experienceYears: f.experienceYears ?? null }
    : { kind, ...NO_WORK, collegeId: f.collegeId ?? null, branch: f.branch ?? null, year: f.year ?? null, qualification: f.qualification ?? null };
}

/** The Degree / Course and Branch / Stream lists (Settings → Degrees & branches), in their saved order. */
export async function educationLists() {
  const [d, b] = await Promise.all([
    db.select({ name: degrees.name }).from(degrees).orderBy(asc(degrees.sortOrder), asc(degrees.id)),
    db.select({ name: branches.name }).from(branches).orderBy(asc(branches.sortOrder), asc(branches.id)),
  ]);
  return { degrees: d.map((x) => x.name), branches: b.map((x) => x.name) };
}

/** The owner a form may set: unchanged, or an active user. Anything else (a stale or crafted id) is refused. */
export async function ownerAllowed(id: number | null, current?: number | null): Promise<boolean> {
  if (id === null || id === current) return true;
  return !!(await db.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.active, true))).limit(1))[0];
}

/**
 * Type first, then its own fields: a student has a college (from the list), branch, year and degree / course;
 * a working professional has a company, work designation (job title) and years of experience.
 */
export async function readPlace(form: FormData, errors: Record<string, string>): Promise<Place> {
  if (str(form, "kind") === "professional") {
    const company = optional(form, "company"), workDesignation = optional(form, "work_designation");
    const exp = optional(form, "experience_years");
    const experienceYears = exp === null ? null : Number(exp);
    if (experienceYears !== null && !EXPERIENCE_RANGES.some((r) => r.value === experienceYears)) errors.experience_years = "Choose a range from the list.";
    Object.assign(errors, lengthErrors({ company: [company, LIMITS.short, "The company"], work_designation: [workDesignation, LIMITS.short, "The work designation"] }));
    return placeFor("professional", { company, workDesignation, experienceYears: errors.experience_years ? null : experienceYears });
  }
  const lists = await educationLists();
  const branch = fromList(lists.branches, optional(form, "branch")), qualification = fromList(lists.degrees, optional(form, "qualification"));
  Object.assign(errors, lengthErrors({ branch: [branch, LIMITS.short, "The branch"], qualification: [qualification, LIMITS.short, "The degree / course"] }));
  return placeFor("student", { collegeId: await readCollegeId(form, "college_id", errors), branch, year: parseYear(str(form, "year")), qualification });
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

/** A text[] literal for `&&` (overlap) checks; an empty list matches nothing. */
const textArray = (keys: string[]) => (keys.length ? sql`ARRAY[${sql.join(keys.map((k) => sql`${k}`), sql`, `)}]::text[]` : sql`'{}'::text[]`);

/** An existing learner with the same phone (last 10 digits) or email; undefined scope = everyone. */
export async function findExistingLearner(phones: string[], emails: string[], scope?: SQL, exceptId?: number): Promise<number | null> {
  const { phoneKeys, emailKeys } = keysFor(phones, emails);
  if (phoneKeys.length === 0 && emailKeys.length === 0) return null;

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

/**
 * Fills details on an existing learner only where they are still blank, and only the fields of the type they already
 * are (a saved student never gets a company, a saved professional never gets a college). New phones / emails are added.
 * Returns true when anything changed.
 */
export async function fillBlankDetails(learnerId: number, details: Partial<Omit<Place, "kind">> & { city?: string | null; phones?: string[]; emails?: string[] }): Promise<boolean> {
  const [cur] = await db.select().from(learners).where(eq(learners.id, learnerId)).limit(1);
  if (!cur) return false;
  const patch: Partial<typeof learners.$inferInsert> = {};
  const fields = cur.kind === "student" ? (["collegeId", "branch", "year", "qualification"] as const) : (["company", "workDesignation", "experienceYears"] as const);
  for (const f of fields) if ((cur[f] === null || cur[f] === "") && details[f] != null && details[f] !== "") Object.assign(patch, { [f]: details[f] });
  if (!cur.city && details.city) patch.city = details.city;
  // Contacts are merged, never replaced: a row with the same phone but a new email adds the email. A phone or email
  // another learner already has is left out, so one contact never belongs to two learners.
  const { phoneKeys: wantP, emailKeys: wantE } = keysFor(details.phones ?? [], details.emails ?? []);
  const others = wantP.length || wantE.length
    ? await db.select({ p: learners.phoneKeys, e: learners.emailKeys }).from(learners).where(and(ne(learners.id, learnerId), sql`(${learners.phoneKeys} && ${textArray(wantP)} or ${learners.emailKeys} && ${textArray(wantE)})`))
    : [];
  const pk = new Set([...cur.phoneKeys, ...others.flatMap((o) => o.p)]), ek = new Set([...cur.emailKeys, ...others.flatMap((o) => o.e)]);
  const newPhones = (details.phones ?? []).filter((p) => { const k = phoneKey(p); return !!k && !pk.has(k) && !!pk.add(k); });
  const newEmails = (details.emails ?? []).filter((e) => { const k = emailKey(e); return !!k && !ek.has(k) && !!ek.add(k); });
  if (newPhones.length || newEmails.length) {
    const phones = [...cur.phones, ...newPhones].slice(0, 5), emails = [...cur.emails, ...newEmails].slice(0, 5);
    Object.assign(patch, { phones, emails, ...keysFor(phones, emails) });
  }
  if (Object.keys(patch).length === 0) return false;
  await db.update(learners).set({ ...patch, updatedAt: new Date() }).where(eq(learners.id, learnerId));
  return true;
}
