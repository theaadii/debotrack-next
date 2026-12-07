"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import type { ImportState } from "@/lib/import-state";
import { normalizeHeader } from "@/lib/csv-schema";
import { emailKey, phoneKey } from "@/lib/phone";
import { blankish, optionalInt, str, tidy } from "@/lib/utils";
import { collegeErrors, emailProblem, LIMITS, phoneProblem, tooLong } from "@/lib/validate";
import { parseYear } from "@/lib/year";
import { importSpreadsheet, OUT_OF_TIME, TIME_BUDGET_MS } from "@/server/importer";
import { ImportError, readSpreadsheet } from "@/server/spreadsheet";
import { findCollegeByName, readCollegeId } from "@/server/learner-service";
import { db } from "@/db";
import { batches, colleges, connections, learners, programs } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";

function fileFrom(form: FormData): File | string {
  const f = form.get("file");
  if (f instanceof File && f.size > 0) return f;
  if (f instanceof File && f.name) return "That file is empty. Add the column titles and at least one row, then try again.";
  return "Choose a .csv or .xlsx file to import.";
}

/** Our own wording for the screen; anything else is logged and kept off it. */
function reason(e: unknown, fallback: string) {
  if (e instanceof ImportError) return e.message;
  console.error("Import failed", e);
  return fallback;
}

/** Imports learners (and, unless "learners only", their enquiries) from a spreadsheet. */
export async function importAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const session = await requireSession();
  if (!session.can("leads.import")) return { error: "You don't have permission to import." };
  const file = fileFrom(form);
  if (typeof file === "string") return { error: file };

  const learnersOnly = form.get("learners_only") === "1";
  const yearRaw = str(form, "all_year");
  if (yearRaw && parseYear(yearRaw) === null) return { error: "That year isn't valid. Choose 1st to 5th year." };
  const bad: Record<string, string> = {};
  const allCollegeId = await readCollegeId(form, "all_college_id", bad);
  if (bad.all_college_id) return { error: bad.all_college_id };

  // The CSV's title and code are both required. A code means one file: reusing one is refused unless the title is the same too
  // (the same file continued, e.g. after rows were skipped), so the code always tells where a learner came from.
  const csvTitle = tidy(str(form, "csv_title")), csvCode = tidy(str(form, "csv_code"));
  if (!csvTitle) return { error: "Enter a title for this CSV." };
  if (!csvCode) return { error: "Enter a code for this CSV." };
  const tooBig = tooLong(csvTitle, LIMITS.short, "The CSV title") ?? tooLong(csvCode, 40, "The CSV code");
  if (tooBig) return { error: tooBig };
  const [used] = await db.select({ title: learners.csvTitle }).from(learners).where(sql`lower(${learners.csvCode}) = lower(${csvCode})`).limit(1);
  if (used && used.title?.toLowerCase() !== csvTitle.toLowerCase()) return { error: `The code “${csvCode}” is already used by the CSV “${used.title}”. Use another code, or keep that exact title to continue the same CSV.` };

  // "Same for every row" program, and optionally one of its batches.
  const programId = optionalInt(form, "all_program_id"), batchId = optionalInt(form, "all_batch_id");
  if (!learnersOnly && programId) {
    const [p] = await db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId)).limit(1);
    if (!p) return { error: "That program no longer exists." };
    if (batchId) {
      const [b] = await db.select({ id: batches.id }).from(batches).where(and(eq(batches.id, batchId), eq(batches.programId, programId))).limit(1);
      if (!b) return { error: "That batch isn't in the chosen program." };
    }
  }

  try {
    const grid = await readSpreadsheet(file);
    const result = await importSpreadsheet(session, grid, {
      learnersOnly,
      defaultSourceId: optionalInt(form, "default_source_id"),
      assign: str(form, "assign") || "me",
      all: { collegeId: allCollegeId ?? undefined, branch: str(form, "all_branch") || undefined, year: yearRaw ? parseYear(yearRaw) : undefined, ...(!learnersOnly && programId ? { programId, batchId: batchId ?? undefined } : {}) },
      csv: { title: csvTitle, code: csvCode },
    });
    revalidatePath("/leads");
    revalidatePath("/learners");
    revalidatePath("/colleges");
    revalidatePath("/dashboard");
    return { result };
  } catch (e) {
    return { error: reason(e, "The import failed.") };
  }
}

const CONNECTION_COLS: Record<string, "name" | "designation" | "phone" | "email" | "institution" | "notes"> = {
  name: "name", fullname: "name", contactname: "name", designation: "designation", role: "designation", position: "designation",
  phone: "phone", mobile: "phone", mobileno: "phone", phonenumber: "phone", email: "email", emailid: "email",
  schoolcollege: "institution", college: "institution", school: "institution", institution: "institution", institute: "institution", notes: "notes", note: "notes", remarks: "notes",
};

/** One key per contact (phone, email): a connection sharing any of them with a saved one is the same person. */
function contactKey(name: string, collegeId: number | null, phone?: string | null, email?: string | null): string[] {
  const who = `${tidy(name).toLowerCase()}|${collegeId ?? ""}`;
  const p = phone ? phoneKey(phone) : null, e = email ? emailKey(email) : null;
  return [p && `${who}|p${p}`, e && `${who}|e${e}`].filter((k): k is string => !!k);
}

export async function importConnectionsAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const session = await requireSession();
  if (!session.can("connections.manage")) return { error: "You don't have permission to import connections." };
  const file = fileFrom(form);
  if (typeof file === "string") return { error: file };

  try {
    const grid = await readSpreadsheet(file);
    const cols = grid[0]!.map((h) => CONNECTION_COLS[normalizeHeader(h)] ?? null);
    if (!cols.includes("name")) return { error: "No “Name” column found. The first row must be the column titles." };

    const out = { created: 0, failed: [] as { row: number; reason: string }[] };
    const saved = await db.select({ name: connections.name, collegeId: connections.collegeId, phone: connections.phone, email: connections.email }).from(connections);
    const known = new Set(saved.flatMap((c) => contactKey(c.name, c.collegeId, c.phone, c.email)));
    const stopAt = Date.now() + TIME_BUDGET_MS;
    for (let r = 1; r < grid.length; r++) {
      if (Date.now() > stopAt) {
        out.failed.push({ row: r + 1, reason: OUT_OF_TIME });
        break;
      }
      const v: Partial<Record<(typeof cols)[number] & string, string>> = {};
      cols.forEach((k, i) => k && (v[k] = k === "name" ? (grid[r]![i] ?? "").trim() : blankish((grid[r]![i] ?? "").trim())));
      if (Object.values(v).every((x) => !x)) continue;
      try {
        if (!v.name) throw new ImportError("Missing name.");
        if (!v.phone && !v.email) throw new ImportError("Needs a phone number or an email.");
        const bad = tooLong(v.name, LIMITS.name, "The name") ?? (v.phone ? phoneProblem(v.phone) : null) ?? (v.email ? emailProblem(v.email) : null)
          ?? tooLong(v.designation, LIMITS.short, "The designation") ?? tooLong(v.notes, LIMITS.long, "The notes");
        if (bad) throw new ImportError(bad);
        const collegeId = await findCollegeByName(v.institution);
        if (v.institution && !collegeId) throw new ImportError(`“${v.institution}” is not in the college list. Add it under Schools & Colleges, then import this row again.`);
        // The same file imported again: the same name at the same college with the same phone or email is already saved.
        const key = contactKey(v.name, collegeId, v.phone, v.email);
        if (key.some((k) => known.has(k))) throw new ImportError(`${v.name} is already saved with this phone or email.`);
        await db.insert(connections).values({ name: v.name, designation: v.designation || null, phone: v.phone || null, email: v.email || null, collegeId, notes: v.notes || null, ownerId: session.user.id });
        key.forEach((k) => known.add(k));
        out.created++;
      } catch (e) {
        out.failed.push({ row: r + 1, reason: reason(e, "Could not import this row.") });
      }
    }
    revalidatePath("/connections");
    return { added: out };
  } catch (e) {
    return { error: reason(e, "The import failed.") };
  }
}

const COLLEGE_COLS: Record<string, "name" | "city" | "website"> = {
  name: "name", college: "name", collegename: "name", school: "name", schoolcollege: "name", institution: "name", institute: "name",
  city: "city", town: "city", website: "website", web: "website", url: "website",
};

/** Adds names to the college list from a spreadsheet. A name already in the list (ignoring case) is skipped and reported. */
export async function importCollegesAction(_prev: ImportState, form: FormData): Promise<ImportState> {
  const session = await requireSession();
  if (!session.can("learners.manage")) return { error: "You don't have permission to add colleges." };
  const file = fileFrom(form);
  if (typeof file === "string") return { error: file };

  try {
    const grid = await readSpreadsheet(file);
    const cols = grid[0]!.map((h) => COLLEGE_COLS[normalizeHeader(h)] ?? null);
    if (!cols.includes("name")) return { error: "No “Name” column found. The first row must be the column titles." };

    const out = { created: 0, failed: [] as { row: number; reason: string }[] };
    const stopAt = Date.now() + TIME_BUDGET_MS;
    for (let r = 1; r < grid.length; r++) {
      if (Date.now() > stopAt) {
        out.failed.push({ row: r + 1, reason: OUT_OF_TIME });
        break;
      }
      const v: Partial<Record<"name" | "city" | "website", string>> = {};
      cols.forEach((k, i) => k && (v[k] = k === "name" ? tidy(grid[r]![i] ?? "") : blankish(tidy(grid[r]![i] ?? ""))));
      if (Object.values(v).every((x) => !x)) continue;
      try {
        const c = { name: v.name ?? "", city: v.city || null, website: v.website || null };
        const problem = Object.values(collegeErrors(c))[0];
        if (problem) throw new ImportError(problem);
        const [made] = await db.insert(colleges).values(c).onConflictDoNothing().returning({ id: colleges.id });
        if (!made) throw new ImportError(`“${v.name}” is already in the list.`);
        out.created++;
      } catch (e) {
        out.failed.push({ row: r + 1, reason: reason(e, "Could not import this row.") });
      }
    }
    revalidatePath("/colleges");
    return { added: out };
  } catch (e) {
    return { error: reason(e, "The import failed.") };
  }
}
