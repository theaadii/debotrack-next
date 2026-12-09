import "server-only";
import { and, asc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { branches, colleges, degrees, leads, learners, roles, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { canBeCounsellor } from "@/lib/permissions";
import { emailKey, keysFor, phoneKey } from "@/lib/phone";
import { echo, type FormState } from "@/lib/form-state";
import { EXPERIENCE_RANGES, optional, optionalInt, parseId, str, tidy } from "@/lib/utils";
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

export const OWNER_PROBLEM = "Choose an active Administrator or Counsellor.";

/**
 * The counsellor a lead or learner may be given: unassigned, or an active Administrator or Counsellor (level 2 or 3).
 * `current` (the saved one) may stay when its sign-in has since been turned off, never when their role isn't level 2 or 3.
 */
export async function ownerAllowed(id: number | null, current?: number | null): Promise<boolean> {
  if (id === null) return true;
  const [u] = await db.select({ active: users.active, level: roles.level }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, id)).limit(1);
  return !!u && canBeCounsellor(u.level) && (u.active || id === current);
}

/** Who a new lead or learner goes to when nobody is picked: the person adding it, unless they can't be a counsellor (then nobody). */
export const defaultOwner = (s: Session) => (canBeCounsellor(s.user.level) ? s.user.id : null);

/**
 * What an edit form needs about the saved counsellor: kept as a choice even when their sign-in is off, but when their role
 * isn't Administrator or Counsellor (active or not) it is barred and someone else must be chosen.
 */
export async function savedOwner(id: number | null, name: string | null) {
  const [u] = id === null ? [] : await db.select({ level: roles.level }).from(users).innerJoin(roles, eq(roles.id, users.roleId)).where(eq(users.id, id)).limit(1);
  const ownerBarred = !!u && !canBeCounsellor(u.level);
  return {
    ownerBarred,
    /** For the form's counsellor field. */
    ownerValue: id !== null && !ownerBarred ? String(id) : "",
    currentOwner: id !== null && !ownerBarred ? { id, name: name ?? "Former user" } : null,
  };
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

/** Learners with one of these phones (last 10 digits) or emails, oldest first; undefined scope = everyone. */
async function learnersWith(phones: string[], emails: string[], scope?: SQL, exceptId?: number) {
  const { phoneKeys, emailKeys } = keysFor(phones, emails);
  if (phoneKeys.length === 0 && emailKeys.length === 0) return [];

  const parts: SQL[] = [];
  if (phoneKeys.length) parts.push(sql`${learners.phoneKeys} && ${textArray(phoneKeys)}`);
  if (emailKeys.length) parts.push(sql`${learners.emailKeys} && ${textArray(emailKeys)}`);

  return db
    .select({ id: learners.id, name: learners.name, phones: learners.phones, emails: learners.emails, city: learners.city })
    .from(learners)
    .where(and(sql`(${sql.join(parts, sql` or `)})`, scope, exceptId ? ne(learners.id, exceptId) : undefined))
    .orderBy(learners.id)
    .limit(10);
}

/** The oldest learner with one of these contacts. */
export async function findExistingLearner(phones: string[], emails: string[], scope?: SQL, exceptId?: number): Promise<number | null> {
  return (await learnersWith(phones, emails, scope, exceptId))[0]?.id ?? null;
}

/**
 * Numbers get shared, and mistyped, so a form never decides by itself that two people are one. When a phone or email
 * here belongs to other learners, nothing is saved until the person picks "merge" (into one of them) or "keep
 * separate" (the dialog posts the same form again with match_choice, match_id and match_seen).
 *  - null: go ahead (nobody else has them, or "keep separate")
 *  - { mergeInto }: use that learner
 *  - { ask }: send this back to the form
 */
export async function askAboutMatch(
  form: FormData,
  phones: string[],
  emails: string[],
  opts: { scope?: SQL; exceptId?: number; merge?: string; separate: string },
): Promise<{ ask: FormState } | { mergeInto: number } | null> {
  const all = await learnersWith(phones, emails, undefined, opts.exceptId);
  if (all.length === 0) return null;
  // Another counsellor's learner: say the name only, and never offer to merge into them.
  const own = opts.scope ? await learnersWith(phones, emails, opts.scope, opts.exceptId) : all;
  const mine = new Set(own.map((r) => r.id));
  // Your own first, so the list's limit never hides the one you could merge with.
  const found = [...own, ...all.filter((r) => !mine.has(r.id))].slice(0, 10);
  const seen = found.map((r) => r.id).join(",");
  if (str(form, "match_seen") === seen) {
    const choice = str(form, "match_choice"), id = optionalInt(form, "match_id");
    if (choice === "separate") return null;
    if (choice === "merge" && opts.merge && id !== null && mine.has(id)) return { mergeInto: id };
  }
  const counts = await db.select({ id: leads.learnerId, n: sql<number>`count(*)::int` }).from(leads).where(inArray(leads.learnerId, found.map((r) => r.id))).groupBy(leads.learnerId);
  const matches = found.map((r) => {
    if (!mine.has(r.id)) return { id: r.id, name: r.name, details: ["Looked after by another counsellor."], open: false };
    const n = counts.find((c) => c.id === r.id)?.n ?? 0;
    return { id: r.id, name: r.name, details: [r.phones.join(", "), r.emails.join(", "), r.city ?? "", `${n} lead${n === 1 ? "" : "s"}`].filter(Boolean), open: true };
  });
  return { ask: { values: echo(form), duplicate: { matches, seen, merge: mine.size ? opts.merge : undefined, separate: opts.separate } } };
}

/** Every new learner goes through here, so the keys used to recognise them are always set. */
export async function insertLearner(
  q: DbOrTx,
  learner: Place & { name: string; phones: string[]; emails: string[]; city: string | null; ownerId: number | null; csvTitle?: string | null; csvCode?: string | null },
): Promise<number> {
  const [row] = await q.insert(learners).values({ ...learner, ...keysFor(learner.phones, learner.emails) }).returning({ id: learners.id });
  return row!.id;
}

/**
 * Fills details on an existing learner only where they are still blank, and only the fields of the type they already
 * are (a saved student never gets a company, a saved professional never gets a college). New phones / emails are added.
 * Returns true when anything changed. `shared`: the person chose "keep separate", so add contacts others have too.
 */
export async function fillBlankDetails(learnerId: number, details: Partial<Omit<Place, "kind">> & { city?: string | null; phones?: string[]; emails?: string[] }, shared = false, q: DbOrTx = db): Promise<boolean> {
  const [cur] = await q.select().from(learners).where(eq(learners.id, learnerId)).limit(1);
  if (!cur) return false;
  const patch: Partial<typeof learners.$inferInsert> = {};
  const fields = cur.kind === "student" ? (["collegeId", "branch", "year", "qualification"] as const) : (["company", "workDesignation", "experienceYears"] as const);
  for (const f of fields) if ((cur[f] === null || cur[f] === "") && details[f] != null && details[f] !== "") Object.assign(patch, { [f]: details[f] });
  if (!cur.city && details.city) patch.city = details.city;
  // Contacts are merged, never replaced: a row with the same phone but a new email adds the email. A phone or email
  // another learner already has is left out unless `shared`, so an import never spreads one contact over two learners.
  const { phoneKeys: wantP, emailKeys: wantE } = keysFor(details.phones ?? [], details.emails ?? []);
  const others = !shared && (wantP.length || wantE.length)
    ? await q.select({ p: learners.phoneKeys, e: learners.emailKeys }).from(learners).where(and(ne(learners.id, learnerId), sql`(${learners.phoneKeys} && ${textArray(wantP)} or ${learners.emailKeys} && ${textArray(wantE)})`))
    : [];
  const pk = new Set([...cur.phoneKeys, ...others.flatMap((o) => o.p)]), ek = new Set([...cur.emailKeys, ...others.flatMap((o) => o.e)]);
  const newPhones = (details.phones ?? []).filter((p) => { const k = phoneKey(p); return !!k && !pk.has(k) && !!pk.add(k); });
  const newEmails = (details.emails ?? []).filter((e) => { const k = emailKey(e); return !!k && !ek.has(k) && !!ek.add(k); });
  if (newPhones.length || newEmails.length) {
    const phones = [...cur.phones, ...newPhones].slice(0, 5), emails = [...cur.emails, ...newEmails].slice(0, 5);
    Object.assign(patch, { phones, emails, ...keysFor(phones, emails) });
  }
  if (Object.keys(patch).length === 0) return false;
  await q.update(learners).set({ ...patch, updatedAt: new Date() }).where(eq(learners.id, learnerId));
  return true;
}
